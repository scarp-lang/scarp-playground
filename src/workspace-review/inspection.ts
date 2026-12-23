import {
  capturePreflightSnapshot, comparePreflightSnapshot, inspectProjectPreflight,
  type PreflightIssue,
} from '../project-preflight';
import type { Workspace } from '../workspace';
import { reviewTextEdits, splitExactLines, type TextEdit } from './line-merge';
import {
  materializeWorkspaceReview,
  type FileReview, type ReviewApplication, type WorkspaceReviewChoices, type WorkspaceReviewPlan,
} from './plan';
import { reviewOk, type ReviewResult } from './bundle';

export const MAX_FINDINGS_IN_REVIEW = 20;
export const MAX_VISIBLE_REVIEW_LINES = 28;
export const MAX_VISIBLE_LINE_SCALARS = 200;
export const MAX_REVIEW_REPORT_BYTES = 10 * 1024;

export type ReviewSide = 'before' | 'current' | 'after' | 'merged';
export type ReviewEol = 'LF' | 'CRLF' | 'CR' | 'none';
export type VisibleLine = Readonly<{
  number: number;
  visible: string;
  eol: ReviewEol;
  clipped: boolean;
}>;
export type VisibleSource =
  | { state: 'absent' }
  | { state: 'unavailable' }
  | { state: 'visible'; lines: readonly VisibleLine[]; totalLines: number; offset: number };

export type ReviewFindings = Readonly<{
  status: 'complete' | 'incomplete';
  newRiskCount: number;
  previousRiskCount: number;
  nextRiskCount: number;
  findings: readonly PreflightIssue[];
  truncated: boolean;
}>;

export type WorkspaceReviewPreview = Readonly<{
  applied: ReviewApplication;
  findings: ReviewFindings;
  requiresAcknowledgement: boolean;
}>;

const controls = new Map<number, string>([
  [0x200b, 'ZWSP'], [0x200c, 'ZWNJ'], [0x200d, 'ZWJ'], [0x200e, 'LRM'], [0x200f, 'RLM'],
  [0x202a, 'LRE'], [0x202b, 'RLE'], [0x202c, 'PDF'], [0x202d, 'LRO'], [0x202e, 'RLO'],
  [0x2060, 'WJ'], [0x2066, 'LRI'], [0x2067, 'RLI'], [0x2068, 'FSI'], [0x2069, 'PDI'],
  [0x2028, 'LS'], [0x2029, 'PS'], [0xfeff, 'BOM'], [0x00a0, 'NBSP'],
]);

function displayFragment(text: string): { visible: string; clipped: boolean } {
  let visible = '';
  let seen = 0;
  for (const char of text) {
    if (seen++ >= MAX_VISIBLE_LINE_SCALARS) return { visible, clipped: true };
    const point = char.codePointAt(0)!;
    const label = controls.get(point);
    if (char === '\t') visible += '⇥';
    else if (label) visible += '[' + label + ']';
    else if (point <= 0x1f || (point >= 0x7f && point <= 0x9f)) {
      visible += '[U+' + point.toString(16).toUpperCase().padStart(4, '0') + ']';
    } else {
      visible += char;
    }
  }
  return { visible, clipped: false };
}

function visibleLine(line: string, number: number): VisibleLine {
  const eol = line.endsWith('\r\n') ? 'CRLF'
    : line.endsWith('\r') ? 'CR'
    : line.endsWith('\n') ? 'LF' : 'none';
  const body = eol === 'none' ? line : line.slice(0, eol === 'CRLF' ? -2 : -1);
  return { number, eol, ...displayFragment(body) };
}

export function reviewSideText(file: FileReview, side: ReviewSide): string | null {
  if (side === 'merged') return file.textMerge?.kind === 'merged' ? file.textMerge.text : null;
  return file[side];
}

export function inspectVisibleSource(
  file: FileReview, side: ReviewSide, requestedOffset: number,
): VisibleSource {
  const text = reviewSideText(file, side);
  if (text === null) return { state: 'absent' };
  const split = splitExactLines(text);
  if (!split) return { state: 'unavailable' };
  const offset = Number.isSafeInteger(requestedOffset)
    ? Math.max(0, Math.min(requestedOffset, Math.max(0, split.length - MAX_VISIBLE_REVIEW_LINES)))
    : 0;
  return {
    state: 'visible',
    offset,
    totalLines: split.length,
    lines: split.slice(offset, offset + MAX_VISIBLE_REVIEW_LINES)
      .map((line, index) => visibleLine(line, offset + index + 1)),
  };
}

export type ReviewEditSummary =
  | { available: false }
  | { available: true; edits: Array<{
      beforeStart: number; beforeCount: number; afterStart: number; afterCount: number;
      examples: readonly VisibleLine[];
    }>; total: number };

function describeEdit(edit: TextEdit, shift: number) {
  const afterStart = edit.start + shift + 1;
  return {
    beforeStart: edit.start + 1,
    beforeCount: edit.end - edit.start,
    afterStart,
    afterCount: edit.replacement.length,
    examples: edit.replacement.slice(0, 4).map((text, i) => visibleLine(text, afterStart + i)),
  };
}

export function summarizeReviewEdits(file: FileReview): ReviewEditSummary {
  const prior = file.current ?? '';
  const incoming = file.after ?? '';
  const summary = reviewTextEdits(prior, incoming);
  if (!summary.ok) return { available: false };
  let shift = 0;
  const edits = [];
  for (const row of summary.edits.slice(0, 16)) {
    edits.push(describeEdit(row, shift));
    shift += row.replacement.length - (row.end - row.start);
  }
  return { available: true, edits, total: summary.edits.length };
}

export function checkProposedWorkspace(before: Workspace, after: Workspace): ReviewFindings {
  const oldReport = inspectProjectPreflight(before);
  const nextReport = inspectProjectPreflight(after);
  const reportRisk = (issue: PreflightIssue) => issue.severity === 'blocker' ||
    (issue.category === 'imports' && issue.severity === 'warning');
  const previousRiskCount = oldReport.ok ? oldReport.issues.filter(reportRisk).length : 0;
  const nextRiskCount = nextReport.ok ? nextReport.issues.filter(reportRisk).length : 0;
  const delta = comparePreflightSnapshot(capturePreflightSnapshot(oldReport), nextReport);
  if (!delta || delta.truncated) {
    return {
      status: 'incomplete',
      previousRiskCount,
      nextRiskCount,
      newRiskCount: 0,
      findings: [],
      truncated: !!delta?.truncated,
    };
  }
  const risk = delta.introduced.filter(reportRisk);
  return {
    status: 'complete',
    previousRiskCount,
    nextRiskCount,
    newRiskCount: risk.length,
    findings: risk.slice(0, MAX_FINDINGS_IN_REVIEW),
    truncated: risk.length > MAX_FINDINGS_IN_REVIEW,
  };
}

export function previewWorkspaceReview(
  current: Workspace, plan: WorkspaceReviewPlan, choices: WorkspaceReviewChoices,
): ReviewResult<WorkspaceReviewPreview> {
  const applied = materializeWorkspaceReview(current, plan, choices);
  if (!applied.ok) return applied;
  const findings = checkProposedWorkspace(current, applied.value.workspace);
  return reviewOk({
    applied: applied.value,
    findings,
    requiresAcknowledgement: findings.status === 'incomplete' || findings.newRiskCount > 0,
  });
}

/** Deliberately excludes source, user title/note, program input, and output. */
export function workspaceReviewSummary(
  preview: WorkspaceReviewPreview,
): string {
  const { applied, findings } = preview;
  return [
    'Scarp Playground change review',
    'Selected source operations: ' + applied.changedPaths.length,
    'Entrypoint changed: ' + (applied.entryChanged ? 'yes' : 'no'),
    'Workspace source bytes: ' + applied.beforeBytes + ' → ' + applied.afterBytes,
    'Advisory import review: ' + findings.status,
    'New import or structural findings: ' +
      (findings.status === 'complete' ? findings.newRiskCount : 'not established'),
    '',
    ...applied.selections.map(row => row.path + ': ' + row.action),
    '',
    'No source contents, user notes, test input or compiler output are included.',
    '',
  ].join('\n');
}
