import { measureUtf8 } from '../utf8';
import type { ComparisonChannel } from './comparison';
import type { ScenarioRunPlan, ScenarioRunReport } from './runner';
import { MAX_SCENARIO_ROWS, validateScenarioCatalog } from './catalog';

export const MAX_REDUCTION_PAIRS = 9;
export const MAX_REDUCTION_INPUT_LINES = 192;
export const MAX_REDUCTION_DURATION_MS = 42_000;

export type DifferenceWitness =
  | Readonly<{ kind: 'streams'; channels: readonly ComparisonChannel[] }>
  | Readonly<{ kind: 'outcome'; baselineCode: string | null; candidateCode: string | null }>;

export type ReductionState =
  | 'reduced' | 'unchanged' | 'not-reproducible' | 'budget' | 'cancelled' | 'invalid';

export type ReductionResult = Readonly<{
  state: ReductionState;
  original: string;
  input: string;
  originalBytes: number;
  bytes: number;
  originalLines: number;
  lines: number;
  comparedPairs: number;
  witness: DifferenceWitness | null;
  rejectedVariants: number;
  skippedVariants: number;
  completedWithinLimit: boolean;
}>;

export type ReductionProgress = Readonly<{
  comparedPairs: number;
  maxPairs: number;
  inputLines: number;
  inputBytes: number;
  phase: 'reproduce' | 'remove lines';
}>;

type Attempt = (
  plan: ScenarioRunPlan,
  signal: AbortSignal,
) => Promise<ScenarioRunReport | null>;

function partitionInput(text: string): string[] | null {
  const lines: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '\r' && text[i] !== '\n') continue;
    if (text[i] === '\r' && text[i + 1] === '\n') i++;
    if (lines.length === MAX_REDUCTION_INPUT_LINES) return null;
    lines.push(text.slice(start, i + 1));
    start = i + 1;
  }
  if (start < text.length) {
    if (lines.length === MAX_REDUCTION_INPUT_LINES) return null;
    lines.push(text.slice(start));
  }
  return lines;
}

function bytes(text: string): number {
  const size = measureUtf8(text, 16 * 1024);
  return size.ok ? size.bytes : 0;
}

export function differenceWitness(report: ScenarioRunReport, caseId: string): DifferenceWitness | null {
  if (report.state !== 'complete' || report.rows.length === 0) return null;
  const row = report.rows.find(value=>value.id === caseId);
  if (!row || row.comparison.status !== 'changed') return null;
  const { baseline, candidate, differences } = row.comparison;
  if (baseline.kind === 'execution-error' || candidate.kind === 'execution-error') return null;
  if (baseline.kind !== 'success' || candidate.kind !== 'success') {
    return {
      kind: 'outcome',
      baselineCode: baseline.code,
      candidateCode: candidate.code,
    };
  }
  const channels = [...new Set(differences.map(value=>value.channel))].sort() as ComparisonChannel[];
  return channels.length > 0 ? { kind: 'streams', channels } : null;
}

export function equalDifferenceWitness(a: DifferenceWitness, b: DifferenceWitness | null): boolean {
  if (!b || a.kind !== b.kind) return false;
  if (a.kind === 'outcome' && b.kind === 'outcome') {
    return a.baselineCode === b.baselineCode && a.candidateCode === b.candidateCode;
  }
  if (a.kind === 'streams' && b.kind === 'streams') {
    return a.channels.length === b.channels.length &&
      a.channels.every((value,index)=>value === b.channels[index]);
  }
  return false;
}

function singleInputPlan(plan: ScenarioRunPlan, caseId: string, proposal: string): ScenarioRunPlan | null {
  const result = validateScenarioCatalog({
    ...plan.catalog,
    cases: plan.catalog.cases.map(row=> row.id === caseId ? { ...row, stdin: proposal } : row),
  });
  if (!result.ok || result.value.cases.length > MAX_SCENARIO_ROWS) return null;
  const row = result.value.cases.find(value=>value.id === caseId);
  if (!row) return null;
  return { ...plan, catalog: result.value, cases: [row] };
}

export function canReduceScenario(
  plan: ScenarioRunPlan | null,
  report: ScenarioRunReport,
  caseId: string,
): { ok: true; witness: DifferenceWitness; lineCount: number } | { ok: false; error: string } {
  if (!plan) return { ok: false, error: 'Keep the latest comparison context to reduce one of its inputs.' };
  const entry = plan.cases.find(row=>row.id === caseId);
  if (!entry || !entry.stdin) {
    return { ok: false, error: 'Choose a changed scenario with nonempty input.' };
  }
  const witness = differenceWitness(report,caseId);
  if (!witness) return { ok: false, error: 'This result did not contain a comparable behavior change.' };
  const lines = partitionInput(entry.stdin);
  if (!lines || !lines.length) {
    return { ok: false, error: 'This reducer is limited to input of at most 192 physical lines.' };
  }
  return { ok: true, witness, lineCount: lines.length };
}

export function explainReduction(result: ReductionResult): string {
  switch (result.state) {
  case 'reduced':
    return 'Removed input lines while preserving the same class of observed difference.';
  case 'unchanged':
    return 'No attempted line deletion preserved the original comparison witness.';
  case 'not-reproducible':
    return 'The original behavior difference could not be reproduced, so no reduced input is proposed.';
  case 'budget':
    return 'The reduction stopped at its time or worker budget. Results are bounded, not guaranteed minimal.';
  case 'cancelled':
    return 'Reduction cancelled. No scenario inputs were changed.';
  default:
    return 'The selected comparison is not eligible for input reduction.';
  }
}

function stillComparable(report: ScenarioRunReport | null, id: string, witness: DifferenceWitness): boolean {
  return !!report && equalDifferenceWitness(witness,differenceWitness(report,id));
}

/**
 * Delete contiguous groups of buffered input lines, using the app's
 * serialized worker lane to recheck the same two trusted virtual filesystems.
 * The intended witness is the same changed output channel(s) or same ordered
 * success/diagnostic codes; neither text identity nor global minimality is claimed.
 */
export async function reduceScenarioInput(
  plan: ScenarioRunPlan,
  initialReport: ScenarioRunReport,
  caseId: string,
  execute: Attempt,
  outer: AbortSignal,
  progress?: (value: ReductionProgress)=>void,
): Promise<ReductionResult> {
  const original = plan.cases.find(row=>row.id === caseId)?.stdin ?? '';
  const all = partitionInput(original) ?? [];
  const checked = canReduceScenario(plan,initialReport,caseId);
  let kept = all.slice();
  let calls = 0;
  let rejected = 0;
  let skipped = 0;
  let timeLimit = false;
  const started = typeof performance === 'undefined' ? Date.now() : performance.now();
  const controller = new AbortController();
  const relay = ()=>controller.abort();
  outer.addEventListener('abort',relay,{once:true});
  if (outer.aborted) relay();
  const clock = setTimeout(()=>{
    if (!controller.signal.aborted) {
      timeLimit = true;
      controller.abort();
    }
  },MAX_REDUCTION_DURATION_MS);

  function stopState(): ReductionState | null {
    if (outer.aborted) return 'cancelled';
    if (timeLimit) return 'budget';
    return null;
  }

  function result(state: ReductionState, safe = true): ReductionResult {
    const input = safe ? kept.join('') : original;
    return {
      state, original, input, originalBytes: bytes(original), bytes: bytes(input),
      originalLines: all.length, lines: safe ? kept.length : all.length,
      comparedPairs: calls, rejectedVariants: rejected, skippedVariants: skipped,
      witness: checked.ok ? checked.witness : null,
      completedWithinLimit: state === 'unchanged' || state === 'reduced',
    };
  }

  const observed = new Set<string>([original]);
  async function attempt(parts: string[], phase: ReductionProgress['phase']): Promise<ScenarioRunReport | null> {
    if (controller.signal.aborted || calls >= MAX_REDUCTION_PAIRS) return null;
    const text = parts.join('');
    const next = singleInputPlan(plan,caseId,text);
    if (!next) return null;
    calls++;
    try { progress?.({ comparedPairs:calls, maxPairs:MAX_REDUCTION_PAIRS, inputLines:parts.length,
      inputBytes:bytes(text), phase }); } catch { /* observer cannot keep a worker running */ }
    try {
      return await execute(next,controller.signal);
    } catch {
      return null;
    }
  }

  try {
    if (!checked.ok) return result('invalid',false);
    const initial = await attempt(all,'reproduce');
    const aborted = stopState();
    if (aborted) return result(aborted,false);
    if (!stillComparable(initial,caseId,checked.witness)) return result('not-reproducible',false);

    let buckets = 2;
    while (kept.length > 0 && calls < MAX_REDUCTION_PAIRS) {
      const now = typeof performance === 'undefined' ? Date.now() : performance.now();
      if (now - started >= MAX_REDUCTION_DURATION_MS) return result('budget');
      if (stopState()) return result(stopState()!, !outer.aborted);
      let simplified = false;
      const chunk = Math.ceil(kept.length / buckets);
      for (let offset = 0; offset < kept.length; offset += chunk) {
        if (calls >= MAX_REDUCTION_PAIRS) return result('budget');
        const candidate = [...kept.slice(0,offset), ...kept.slice(offset+chunk)];
        const candidateText = candidate.join('');
        if (observed.has(candidateText)) {
          skipped++;
          continue;
        }
        observed.add(candidateText);
        const trial = await attempt(candidate,'remove lines');
        const stopped = stopState();
        if (stopped) return result(stopped,!outer.aborted);
        if (stillComparable(trial,caseId,checked.witness)) {
          kept = candidate;
          buckets = Math.max(2,buckets-1);
          simplified = true;
          break;
        }
        rejected++;
      }
      if (simplified) continue;
      if (buckets >= kept.length) break;
      buckets = Math.min(kept.length,buckets*2);
    }
    if (calls >= MAX_REDUCTION_PAIRS && kept.length > 0) return result('budget');
    return result(kept.length === all.length ? 'unchanged' : 'reduced');
  } finally {
    clearTimeout(clock);
    outer.removeEventListener('abort',relay);
  }
}
