import type { Workspace } from '../workspace';
import { sameWorkspaceContents } from '../session-safety';
import { measureUtf8 } from '../utf8';
import { MAX_SCENARIO_ROWS, comparisonPolicyLabels, type ScenarioCatalog } from './catalog';
import type { ScenarioRunReport, ScenarioRunRow, ScenarioRunPlan } from './runner';
import type { ComparisonStatus, RunObservation } from './comparison';

export const MAX_SCENARIO_HISTORY = 5;
export const MAX_SCENARIO_HISTORY_TEXT_BYTES = 256 * 1024;
export const MAX_SCENARIO_REPORT_BYTES = 512 * 1024;
export const MAX_SCENARIO_SEARCH_BYTES = 90;

export type ScenarioHistoryEntry = Readonly<{
  id: number;
  report: ScenarioRunReport;
}>;

export type ScenarioHistory = Readonly<{
  nextId: number;
  entries: readonly ScenarioHistoryEntry[];
}>;

export type ScenarioReportFilter = Readonly<{
  scope: 'all' | ComparisonStatus | 'unpaired';
  search: string;
}>;

export type ScenarioReportCounts = Readonly<{
  unchanged: number;
  changed: number;
  inconclusive: number;
  unpaired: number;
  total: number;
}>;

const initial: ScenarioHistory = Object.freeze({ nextId: 1, entries: Object.freeze([]) });

export function newScenarioHistory(): ScenarioHistory { return initial; }

export function scenarioReportCounts(report: ScenarioRunReport): ScenarioReportCounts {
  let unchanged = 0;
  let changed = 0;
  let inconclusive = 0;
  for (const row of report.rows) {
    if (row.comparison.status === 'unchanged') unchanged++;
    else if (row.comparison.status === 'changed') changed++;
    else inconclusive++;
  }
  return { unchanged, changed, inconclusive, unpaired: report.unpaired.length, total: report.totalCases };
}

export function scenarioFinishMessage(report: ScenarioRunReport): string {
  const count = scenarioReportCounts(report);
  const comparisons = count.unchanged + count.changed + count.inconclusive;
  const prefix = report.state === 'deadline' ? 'Comparison reached its time limit.'
    : report.state === 'cancelled' ? 'Comparison was cancelled.'
    : 'Comparison finished.';
  return prefix + ' ' + comparisons + ' completed pair(s): ' +
    count.unchanged + ' unchanged, ' + count.changed + ' changed, ' +
    count.inconclusive + ' inconclusive, ' + count.unpaired + ' not paired.';
}

export type ScenarioHistoryBudget = Readonly<{
  entries: number;
  textBytes: number;
  limit: number;
}>;

/**
 * Count only retained strings, not the original worker streams or stdin.
 * The byte ceiling is independent of the number of past reports: a set of
 * large results cannot retain unbounded clipped output on a mobile tab.
 */
export function retainedScenarioBytes(report: ScenarioRunReport): number {
  if (report.rows.length > MAX_SCENARIO_ROWS || report.unpaired.length > MAX_SCENARIO_ROWS) {
    return MAX_SCENARIO_HISTORY_TEXT_BYTES + 1;
  }
  const chunks = [report.title,report.baselineEntry,report.candidateEntry,report.policy];
  for (const row of report.rows) {
    chunks.push(row.id,row.label,row.comparison.explanation);
    for (const observation of [row.comparison.baseline,row.comparison.candidate]) {
      chunks.push(observation.detail,observation.code ?? '',observation.stdout.excerpt,observation.stderr.excerpt);
    }
    for (const change of row.comparison.differences) {
      chunks.push(change.channel,change.baselineToken,change.candidateToken);
    }
  }
  for (const row of report.unpaired) chunks.push(row.id,row.label);
  let sum = 0;
  for (const chunk of chunks) {
    const count = measureUtf8(chunk,MAX_SCENARIO_HISTORY_TEXT_BYTES-sum);
    if (!count.ok) return MAX_SCENARIO_HISTORY_TEXT_BYTES+1;
    sum += count.bytes;
  }
  return sum;
}

export function scenarioHistoryBudget(history: ScenarioHistory): ScenarioHistoryBudget {
  const entries = history.entries.slice(0,MAX_SCENARIO_HISTORY);
  return {
    entries: entries.length,
    textBytes: entries.reduce((sum,entry)=>sum+retainedScenarioBytes(entry.report),0),
    limit: MAX_SCENARIO_HISTORY_TEXT_BYTES,
  };
}

/**
 * History only owns retained browser observations. Full source snapshots
 * and exact input remain in separate short-lived run planning state.
 */
export function recordScenarioReport(history: ScenarioHistory, report: ScenarioRunReport): ScenarioHistory {
  const id = Number.isSafeInteger(history.nextId) && history.nextId > 0
    && history.nextId < Number.MAX_SAFE_INTEGER ? history.nextId : 1;
  let total = retainedScenarioBytes(report);
  if (total > MAX_SCENARIO_HISTORY_TEXT_BYTES) return history;
  const keep: ScenarioHistoryEntry[] = [{id,report}];
  for (const entry of history.entries.slice(0,MAX_SCENARIO_HISTORY)) {
    if (entry.id === id) continue;
    if (keep.length === MAX_SCENARIO_HISTORY) break;
    const added = retainedScenarioBytes(entry.report);
    if (added > MAX_SCENARIO_HISTORY_TEXT_BYTES - total) break;
    total += added;
    keep.push(entry);
  }
  return { nextId:id+1, entries:keep };
}

export function forgetScenarioReport(history: ScenarioHistory, id: number): ScenarioHistory {
  return { nextId: history.nextId, entries: history.entries.filter(entry=> entry.id !== id) };
}

export function filterScenarioReport(
  report: ScenarioRunReport, query: ScenarioReportFilter,
): { rows: readonly ScenarioRunRow[]; unpaired: ScenarioRunReport['unpaired'] } {
  const term = measureUtf8(query.search, MAX_SCENARIO_SEARCH_BYTES).ok
    ? query.search.toLowerCase().trim() : '';
  const includes = (id: string,label: string) => !term ||
    id.toLowerCase().includes(term) || label.toLowerCase().includes(term);
  return {
    rows: query.scope === 'unpaired' ? [] : report.rows.filter(row=>
      includes(row.id,row.label) &&
      (query.scope === 'all' || row.comparison.status === query.scope),
    ),
    unpaired: query.scope === 'all' || query.scope === 'unpaired'
      ? report.unpaired.filter(row=>includes(row.id,row.label)) : [],
  };
}

/**
 * Suggest failed or absent cases only while the sources and exact case
 * definitions remain unchanged since the earlier run. The caller holds
 * this short-lived rehearsal plan, not the shareable report.
 */
export function scenarioReplaySelection(
  previous: ScenarioRunPlan,
  report: ScenarioRunReport,
  baseline: Workspace,
  candidate: Workspace,
  catalog: ScenarioCatalog,
): { ok: true; cases: string[] } | { ok: false; error: string } {
  if (!sameWorkspaceContents(previous.baseline, baseline) ||
      !sameWorkspaceContents(previous.candidate, candidate)) {
    return { ok: false, error: 'A source snapshot changed. Start a fresh comparison.' };
  }
  if (previous.catalog.policy !== catalog.policy) {
    return { ok: false, error: 'The comparison policy changed. Start a fresh comparison.' };
  }
  const old = new Map(previous.cases.map(row => [row.id, row]));
  const now = new Map(catalog.cases.map(row => [row.id, row]));
  const matches = previous.cases.every(row => {
    const current = now.get(row.id);
    return current?.stdin === row.stdin && current.prompts === row.prompts && current.label === row.label;
  });
  if (!matches) {
    return { ok: false, error: 'One or more original inputs changed. Start a fresh comparison.' };
  }
  const replay = [
    ...report.rows.filter(row => row.comparison.status !== 'unchanged').map(row => row.id),
    ...report.unpaired.map(row => row.id),
  ];
  if (new Set(replay).size !== replay.length || replay.some(id => !old.has(id))) {
    return { ok: false, error: 'Previous results do not identify valid distinct local cases.' };
  }
  return { ok: true, cases: replay };
}

type ExportOptions = Readonly<{
  includeLabels: boolean;
  includeExcerpts: boolean;
}>;

function exportedObservation(observation: RunObservation, excerpts: boolean): object {
  const counts = {
    status: observation.kind,
    diagnosticCode: observation.code,
    stdoutBytes: observation.stdout.bytes,
    stderrBytes: observation.stderr.bytes,
    browserTurnaroundMs: observation.turnaroundMs,
  };
  if (!excerpts) return counts;
  return {
    ...counts,
    detail: observation.detail,
    stdoutExcerpt: observation.stdout.excerpt,
    stdoutWasClipped: observation.stdout.clipped,
    stderrExcerpt: observation.stderr.excerpt,
    stderrWasClipped: observation.stderr.clipped,
  };
}

export function exportScenarioReport(
  report: ScenarioRunReport,
  options: ExportOptions = { includeLabels: false, includeExcerpts: false },
): string | null {
  if (report.totalCases > MAX_SCENARIO_ROWS ||
      report.rows.length + report.unpaired.length !== report.totalCases) return null;

  const dto = {
    format: 'scarp-playground-scenario-report',
    version: 1,
    scope: options.includeExcerpts
      ? 'local bounded output excerpts; no program source or buffered inputs'
      : 'metadata only; no program source, prompt text, or output excerpts',
    browserTimingOnly: true,
    summary: scenarioReportCounts(report),
    policy: report.policy,
    policyLabel: comparisonPolicyLabels[report.policy],
    state: report.state,
    identicalSource: report.identicalSource,
    elapsedMs: report.elapsedMs,
    completedWorkerRuns: report.finishedRuns,
    totalWorkerRuns: report.totalRuns,
    rows: report.rows.map((item, i)=>({
      row: i + 1,
      ...(options.includeLabels ? { label: item.label } : {}),
      classification: item.comparison.status,
      explanation: item.comparison.explanation,
      promptFunctions: item.prompts,
      baseline: exportedObservation(item.comparison.baseline, options.includeExcerpts),
      candidate: exportedObservation(item.comparison.candidate, options.includeExcerpts),
      differenceLocations: item.comparison.differences.map(diff=>({
        stream: diff.channel, line: diff.line, column: diff.column,
        ...(options.includeExcerpts ? { baselineToken: diff.baselineToken, candidateToken: diff.candidateToken } : {}),
      })),
    })),
    unpairedRows: options.includeLabels ? report.unpaired.map(row=>row.label) : report.unpaired.length,
  };

  const payload = JSON.stringify(dto,null,2) + '\n';
  return measureUtf8(payload,MAX_SCENARIO_REPORT_BYTES).ok ? payload : null;
}
