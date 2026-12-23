import { measureUtf8 } from '../utf8';
import { MAX_OUTPUT_BYTES, validatedRunResult } from '../runner/protocol';
import type { RunResult } from '../runner/types';
import type { ComparisonPolicy } from './catalog';

export const MAX_SCENARIO_EXCERPT_BYTES = 3072;
export const MAX_SCENARIO_MESSAGE_BYTES = 360;

export type ObservationKind = 'success' | 'diagnostic' | 'execution-error';
export type ComparisonStatus = 'unchanged' | 'changed' | 'inconclusive';
export type ComparisonChannel = 'stdout' | 'stderr';

export type CapturedText = Readonly<{
  bytes: number;
  excerpt: string;
  clipped: boolean;
}>;

export type RunObservation = Readonly<{
  kind: ObservationKind;
  code: string | null;
  detail: string;
  stdout: CapturedText;
  stderr: CapturedText;
  turnaroundMs: number | null;
}>;

export type FirstDifference = Readonly<{
  channel: ComparisonChannel;
  line: number;
  column: number;
  prefixScalars: number;
  baselineToken: string;
  candidateToken: string;
}>;

export type ScenarioComparison = Readonly<{
  status: ComparisonStatus;
  explanation: string;
  baseline: RunObservation;
  candidate: RunObservation;
  differences: readonly FirstDifference[];
}>;

type SnapshotObservation = {
  observed: RunObservation;
  stdout: string;
  stderr: string;
};

function scalarBytes(cp: number): number {
  if (cp <= 0x7f) return 1;
  if (cp <= 0x7ff) return 2;
  return cp <= 0xffff ? 3 : 4;
}

export function scenarioExcerpt(text: string, limit = MAX_SCENARIO_EXCERPT_BYTES): CapturedText {
  const valid = measureUtf8(text, MAX_OUTPUT_BYTES);
  if (!valid.ok) return { bytes: 0, excerpt: '', clipped: true };
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > MAX_SCENARIO_EXCERPT_BYTES) {
    return { bytes: valid.bytes, excerpt: '', clipped: valid.bytes !== 0 };
  }
  if (valid.bytes <= limit) return { bytes: valid.bytes, excerpt: text, clipped: false };
  let offset = 0;
  let consumed = 0;
  while (offset < text.length) {
    const cp = text.codePointAt(offset)!;
    consumed += scalarBytes(cp);
    if (consumed > limit) break;
    offset += cp > 0xffff ? 2 : 1;
  }
  return { bytes: valid.bytes, excerpt: text.slice(0, offset), clipped: true };
}

function showToken(codepoint: number | undefined): string {
  if (codepoint === undefined) return 'end of output';
  if (codepoint === 0x20) return 'space';
  if (codepoint === 0x09) return 'tab';
  if (codepoint === 0x0a) return 'LF';
  if (codepoint === 0x0d) return 'CR';
  if (codepoint < 0x20 || (codepoint >= 0x7f && codepoint <= 0x9f) ||
      (codepoint >= 0x200b && codepoint <= 0x200f) ||
      (codepoint >= 0x202a && codepoint <= 0x202e) ||
      (codepoint >= 0x2060 && codepoint <= 0x2069)) {
    return 'U+' + codepoint.toString(16).toUpperCase().padStart(4, '0');
  }
  return String.fromCodePoint(codepoint);
}

/** Find a Unicode scalar position while preserving CR, LF and EOF differences. */
export function firstScenarioDifference(
  channel: ComparisonChannel, oldText: string, newText: string,
): FirstDifference | null {
  if (oldText === newText) return null;
  let offset = 0;
  let line = 1;
  let column = 1;
  let prefixScalars = 0;
  let previousCr = false;
  while (offset < oldText.length && offset < newText.length) {
    const oldPoint = oldText.codePointAt(offset)!;
    if (oldPoint !== newText.codePointAt(offset)) break;
    if (oldPoint === 0x0d) {
      line++;
      column = 1;
      previousCr = true;
    } else if (oldPoint === 0x0a) {
      if (!previousCr) line++;
      column = 1;
      previousCr = false;
    } else {
      column++;
      previousCr = false;
    }
    prefixScalars++;
    offset += oldPoint > 0xffff ? 2 : 1;
  }
  // When the matched prefix ends in a CR, an LF/EOF difference occurs on
  // the line terminator; keep the scalar offset even if both sides already
  // appear to advance to the next line in a text editor.
  return {
    channel, line, column, prefixScalars,
    baselineToken: showToken(oldText.codePointAt(offset)),
    candidateToken: showToken(newText.codePointAt(offset)),
  };
}

function elapsed(value: number | null): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 120_000
    ? Math.round(value)
    : null;
}

function observe(raw: unknown, turnaroundMs: number | null): SnapshotObservation {
  const response = validatedRunResult(raw);
  const stdout = response?.stdout ?? '';
  const stderr = response?.stderr ?? '';
  const compilerCode = response?.diagnostic?.code;
  const code = typeof compilerCode === 'string' && /^E[0-9]{4}$/.test(compilerCode)
    ? compilerCode
    : null;
  const kind: ObservationKind = response?.ok ? 'success' : code ? 'diagnostic' : 'execution-error';
  const message = response?.ok ? 'Interpreter completed successfully.'
    : response?.diagnostic?.message || response?.error || 'The browser worker returned no comparable result.';
  return {
    stdout,
    stderr,
    observed: {
      kind,
      code: kind === 'diagnostic' ? code : null,
      detail: scenarioExcerpt(message, MAX_SCENARIO_MESSAGE_BYTES).excerpt,
      stdout: scenarioExcerpt(stdout),
      stderr: scenarioExcerpt(stderr),
      turnaroundMs: elapsed(turnaroundMs),
    },
  };
}

function compareDiagnostics(
  baseline: RunObservation, candidate: RunObservation,
): { status: ComparisonStatus; explanation: string } {
  if (baseline.kind !== candidate.kind) {
    return { status: 'changed', explanation: 'One workspace succeeds and the other produces a compiler diagnostic.' };
  }
  if (baseline.code !== candidate.code) {
    return { status: 'changed', explanation: 'The compiler diagnostic code changed.' };
  }
  return { status: 'unchanged', explanation: 'Both workspaces produced the same compiler diagnostic code.' };
}

/**
 * Compare complete validated streams first, then discard raw text after
 * extracting bounded previews. A timeout/transport failure is inconclusive.
 */
export function compareScenarioRuns(
  rawBefore: unknown,
  rawAfter: unknown,
  policy: ComparisonPolicy,
  beforeMs: number | null = null,
  afterMs: number | null = null,
): ScenarioComparison {
  const before = observe(rawBefore, beforeMs);
  const after = observe(rawAfter, afterMs);
  const baseline = before.observed;
  const candidate = after.observed;
  const retained = { baseline, candidate, differences: [] };
  if (baseline.kind === 'execution-error' || candidate.kind === 'execution-error') {
    return {
      ...retained,
      status: 'inconclusive',
      explanation: 'At least one execution returned no comparable success or compiler diagnostic.',
    };
  }
  if (baseline.kind !== 'success' || candidate.kind !== 'success') {
    return { ...retained, ...compareDiagnostics(baseline, candidate) };
  }
  if (policy === 'outcome-only') {
    return {
      ...retained, status: 'unchanged',
      explanation: 'Both workspaces succeeded; this policy does not compare text streams.',
    };
  }
  const changed: FirstDifference[] = [];
  const stdout = firstScenarioDifference('stdout', before.stdout, after.stdout);
  if (stdout) changed.push(stdout);
  if (policy === 'all-output') {
    const stderr = firstScenarioDifference('stderr', before.stderr, after.stderr);
    if (stderr) changed.push(stderr);
  }
  return changed.length ? {
    baseline, candidate, status: 'changed',
    explanation: 'Selected output streams differ; line endings and trailing text were compared exactly.',
    differences: changed,
  } : {
    ...retained, status: 'unchanged',
    explanation: policy === 'stdout-only'
      ? 'Both succeeded with identical stdout. Stderr was not compared.'
      : 'Both succeeded with identical stdout and stderr.',
  };
}

export function scenarioTransportError(message: string): RunResult {
  return { ok: false, stdout: '', stderr: '', error: message };
}
