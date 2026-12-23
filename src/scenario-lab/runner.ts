import { sameWorkspaceContents } from '../session-safety';
import { validateWorkspace } from '../workspace';
import type { Workspace } from '../workspace';
import type { RunResult } from '../runner/types';
import { reviewError, reviewOk, type ReviewResult } from '../workspace-review/bundle';
import {
  scenarioBudget, validateScenarioCatalog, type ComparisonPolicy, type ScenarioCase, type ScenarioCatalog,
} from './catalog';
import { compareScenarioRuns, scenarioTransportError, type ScenarioComparison } from './comparison';

export const SCENARIO_DEADLINE_MS = 48_000;
export const MAX_SCENARIO_RUNS = 16;

export type ScenarioRunPlan = Readonly<{
  baseline: Workspace;
  candidate: Workspace;
  catalog: ScenarioCatalog;
  cases: readonly ScenarioCase[];
  identicalSource: boolean;
}>;

export type RunSide = 'baseline' | 'candidate';
export type ScenarioProgress = Readonly<{
  caseId: string;
  label: string;
  side: RunSide;
  finishedRuns: number;
  totalRuns: number;
}>;
export type ScenarioRunRow = Readonly<{
  id: string;
  label: string;
  prompts: boolean;
  comparison: ScenarioComparison;
}>;
export type ScenarioRunState = 'complete' | 'cancelled' | 'deadline';
export type ScenarioRunReport = Readonly<{
  title: string;
  state: ScenarioRunState;
  policy: ComparisonPolicy;
  baselineEntry: string;
  candidateEntry: string;
  identicalSource: boolean;
  totalCases: number;
  totalRuns: number;
  finishedRuns: number;
  rows: readonly ScenarioRunRow[];
  unpaired: readonly { id: string; label: string }[];
  elapsedMs: number;
}>;

export type ScenarioExecutor = (
  workspace: Workspace, signal: AbortSignal, stdin: string, prompts: boolean,
) => Promise<RunResult>;

function immutableSource(workspace: Workspace): Workspace {
  const files: Record<string, string> = Object.assign(Object.create(null), workspace.files);
  return Object.freeze({ entry: workspace.entry, files: Object.freeze(files) });
}

export function createScenarioRunPlan(
  baseline: Workspace, candidate: Workspace, raw: unknown, ids: readonly string[],
): ReviewResult<ScenarioRunPlan> {
  if (validateWorkspace(baseline) || validateWorkspace(candidate)) {
    return reviewError('invalid-workspace', 'Both comparison workspaces must fit the Scarp source limits.');
  }
  const parsed = validateScenarioCatalog(raw);
  if (!parsed.ok) return parsed;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length * 2 > MAX_SCENARIO_RUNS ||
      ids.some(id => typeof id !== 'string')) {
    return reviewError('wrong-shape', 'Select one to eight scenarios from this catalog.');
  }
  const selectedIds = new Set(ids);
  const cases = parsed.value.cases.filter(row => selectedIds.has(row.id));
  if (!cases.length || !Array.isArray(ids) || selectedIds.size !== ids.length ||
      cases.length !== ids.length || cases.length * 2 > MAX_SCENARIO_RUNS) {
    return reviewError('wrong-shape', 'Select between one and eight different scenarios from this catalog.');
  }
  return reviewOk(Object.freeze({
    baseline: immutableSource(baseline),
    candidate: immutableSource(candidate),
    catalog: parsed.value,
    cases: Object.freeze(cases),
    identicalSource: sameWorkspaceContents(baseline, candidate),
  }));
}

export function scenarioPlanDetails(plan: ScenarioRunPlan) {
  const selected = { ...plan.catalog, cases: plan.cases };
  return {
    ...scenarioBudget(selected),
    baselineFiles: Object.keys(plan.baseline.files).length,
    candidateFiles: Object.keys(plan.candidate.files).length,
    runs: plan.cases.length * 2,
  };
}

type PerCell = { kind: 'aborted' } | { kind: 'finished'; result: RunResult; elapsed: number | null };
const now = () => typeof performance !== 'undefined' ? performance.now() : Date.now();

function runCell(
  execute: ScenarioExecutor,
  workspace: Workspace,
  row: ScenarioCase,
  signal: AbortSignal,
): Promise<PerCell> {
  if (signal.aborted) return Promise.resolve({ kind: 'aborted' });
  const started = now();
  return new Promise(resolve => {
    let active = true;
    function settle(value: PerCell) {
      if (!active) return;
      active = false;
      signal.removeEventListener('abort', onAbort);
      resolve(value);
    }
    function onAbort() { settle({ kind: 'aborted' }); }
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) {
      onAbort();
      return;
    }
    function failure() {
      if (signal.aborted) onAbort();
      else settle({
        kind: 'finished',
        result: scenarioTransportError('A browser execution failed before producing a comparable result.'),
        elapsed: Math.max(0, now() - started),
      });
    }
    try {
      void Promise.resolve(execute(workspace, signal, row.stdin, row.prompts)).then(
        result => signal.aborted ? onAbort()
          : settle({ kind: 'finished', result, elapsed: Math.max(0, now() - started) }),
        failure,
      );
    } catch {
      failure();
    }
  });
}

function safeProgress(callback: ((p: ScenarioProgress) => void) | undefined, value: ScenarioProgress): void {
  try { callback?.(value); }
  catch {
    // Presentation must not keep a compiler worker running or alter the result.
  }
}

/**
 * Exercise two immutable source snapshots serially through the caller's
 * existing worker adapter. Cancel stops both the current cell and further
 * scheduling. Incomplete pairs are never recorded as matches.
 */
export async function runScenarioMatrix(
  plan: ScenarioRunPlan,
  execute: ScenarioExecutor,
  parent: AbortSignal,
  progress?: (value: ScenarioProgress) => void,
): Promise<ScenarioRunReport> {
  const checked = createScenarioRunPlan(plan.baseline, plan.candidate, plan.catalog, plan.cases.map(row => row.id));
  if (!checked.ok) throw new TypeError(checked.error);
  plan = checked.value;
  const controller = new AbortController();
  const started = now();
  let expired = false;
  let finishedRuns = 0;
  const rows: ScenarioRunRow[] = [];
  const abort = () => controller.abort();
  parent.addEventListener('abort', abort, { once: true });
  if (parent.aborted) abort();
  const deadline = setTimeout(() => {
    if (controller.signal.aborted) return;
    expired = true;
    controller.abort();
  }, SCENARIO_DEADLINE_MS);
  const totalRuns = plan.cases.length * 2;
  try {
    for (const row of plan.cases) {
      if (controller.signal.aborted) break;
      safeProgress(progress, {
        caseId: row.id, label: row.label, side: 'baseline', finishedRuns, totalRuns,
      });
      const baseline = await runCell(execute, plan.baseline, row, controller.signal);
      if (baseline.kind === 'aborted') break;
      finishedRuns++;
      if (controller.signal.aborted) break;
      safeProgress(progress, {
        caseId: row.id, label: row.label, side: 'candidate', finishedRuns, totalRuns,
      });
      const candidate = await runCell(execute, plan.candidate, row, controller.signal);
      if (candidate.kind === 'aborted') break;
      finishedRuns++;
      rows.push({
        id: row.id, label: row.label, prompts: row.prompts,
        comparison: compareScenarioRuns(
          baseline.result, candidate.result, plan.catalog.policy, baseline.elapsed, candidate.elapsed,
        ),
      });
    }
    const completed = new Set(rows.map(row => row.id));
    return {
      title: plan.catalog.title,
      state: expired ? 'deadline' : controller.signal.aborted ? 'cancelled' : 'complete',
      policy: plan.catalog.policy,
      baselineEntry: plan.baseline.entry,
      candidateEntry: plan.candidate.entry,
      identicalSource: plan.identicalSource,
      totalCases: plan.cases.length,
      totalRuns,
      finishedRuns,
      rows,
      unpaired: plan.cases
        .filter(row => !completed.has(row.id))
        .map(({ id, label }) => ({ id, label })),
      elapsedMs: Math.round(Math.max(0, now() - started)),
    };
  } finally {
    clearTimeout(deadline);
    parent.removeEventListener('abort', abort);
  }
}
