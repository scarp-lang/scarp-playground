import { sameWorkspaceContents } from '../session-safety';
import { measureUtf8 } from '../utf8';
import { MAX_FILE_BYTES, validPath, validateWorkspace } from '../workspace';
import type { Workspace } from '../workspace';
import {
  normalizeReviewBundle, reviewError, reviewOk,
  type ReviewBundle, type ReviewChange, type ReviewResult,
} from './bundle';
import { mergeReviewText, type TextMerge } from './line-merge';

export type FileReviewStatus =
  | 'ready'
  | 'already-applied'
  | 'merge-ready'
  | 'conflict';

export type FileReviewReason =
  | 'exact-base'
  | 'matches-incoming'
  | 'both-added'
  | 'deleted-locally'
  | 'modified-before-removal'
  | 'independent-edits'
  | 'overlapping-edits'
  | 'comparison-unavailable';

export type FileDecision = 'keep-local' | 'take-incoming' | 'take-merged';

export type FileReview = Readonly<{
  path: string;
  current: string | null;
  before: string | null;
  after: string | null;
  status: FileReviewStatus;
  reason: FileReviewReason;
  localBytes: number;
  proposedBytes: number;
  available: readonly FileDecision[];
  textMerge: TextMerge | null;
}>;

export type EntryDecision = 'keep-entry' | 'take-entry';
export type EntryReview = Readonly<{
  status: 'same' | 'ready' | 'already-applied' | 'conflict';
  baseline: string;
  current: string;
  incoming: string;
}>;

export type WorkspaceReviewPlan = Readonly<{
  bundle: ReviewBundle;
  baseline: Workspace;
  files: readonly FileReview[];
  entry: EntryReview;
}>;

export type WorkspaceReviewChoices = Readonly<{
  files: Readonly<Record<string, FileDecision>>;
  entry?: EntryDecision;
}>;

export type ReviewSelection = Readonly<{
  path: string;
  decision: FileDecision;
  action: 'add' | 'replace' | 'delete' | 'unchanged';
}>;

export type ReviewApplication = Readonly<{
  workspace: Workspace;
  selections: readonly ReviewSelection[];
  changedPaths: readonly string[];
  entryChanged: boolean;
  beforeBytes: number;
  afterBytes: number;
}>;

function bytes(source: string | null): number {
  if (source === null) return 0;
  const result = measureUtf8(source, MAX_FILE_BYTES);
  if (!result.ok) throw new Error('Expected a validated source before computing review bytes.');
  return result.bytes;
}

function snapshot(source: Workspace): Workspace {
  const files: Record<string, string> = Object.create(null);
  for (const name of Object.keys(source.files)) files[name] = source.files[name];
  return Object.freeze({ entry: source.entry, files: Object.freeze(files) });
}

function fileValue(workspace: Workspace, path: string): string | null {
  return Object.hasOwn(workspace.files, path) ? workspace.files[path] : null;
}

function makeFileReview(
  row: ReviewChange,
  current: string | null,
  status: FileReviewStatus,
  reason: FileReviewReason,
  textMerge: TextMerge | null = null,
): FileReview {
  const available: FileDecision[] = status === 'already-applied'
    ? ['keep-local']
    : ['keep-local', 'take-incoming'];
  if (status === 'merge-ready') available.push('take-merged');
  return Object.freeze({
    ...row, current, status, reason, textMerge,
    localBytes: bytes(current),
    proposedBytes: bytes(row.after),
    available: Object.freeze(available),
  });
}

/**
 * Compare the patch's exact prior/proposed sides to live text. Never infer
 * file identity from a name alone at a conflict; import continues to mean
 * review, not acceptance.
 */
function planFile(row: ReviewChange, current: string | null): FileReview {
  if (current === row.after) return makeFileReview(row, current, 'already-applied', 'matches-incoming');
  if (current === row.before) return makeFileReview(row, current, 'ready', 'exact-base');
  if (row.before === null) return makeFileReview(row, current, 'conflict', 'both-added');
  if (current === null) return makeFileReview(row, current, 'conflict', 'deleted-locally');
  if (row.after === null) return makeFileReview(row, current, 'conflict', 'modified-before-removal');

  const merged = mergeReviewText(row.before, current, row.after);
  if (merged.kind === 'merged') {
    return makeFileReview(row, current, 'merge-ready', 'independent-edits', merged);
  }
  return makeFileReview(
    row, current, 'conflict',
    merged.kind === 'conflict' ? 'overlapping-edits' : 'comparison-unavailable', merged,
  );
}

function planEntry(current: string, baseline: string, incoming: string): EntryReview {
  let status: EntryReview['status'];
  if (baseline === incoming) status = 'same';
  else if (current === incoming) status = 'already-applied';
  else if (current === baseline) status = 'ready';
  else status = 'conflict';
  return Object.freeze({ status, current, baseline, incoming });
}

export function createWorkspaceReviewPlan(
  current: Workspace, candidate: unknown,
): ReviewResult<WorkspaceReviewPlan> {
  const error = validateWorkspace(current);
  if (error) return reviewError('invalid-workspace', error);
  const incoming = normalizeReviewBundle(candidate);
  if (!incoming.ok) return incoming;
  const baseline = snapshot(current);
  const bundle = incoming.value;
  return reviewOk(Object.freeze({
    baseline,
    bundle,
    files: Object.freeze(bundle.changes.map(row => planFile(row, fileValue(baseline, row.path)))),
    entry: planEntry(baseline.entry, bundle.baseEntry, bundle.proposedEntry),
  }));
}

/** Uncontested changes are proposed by default; conflicts require a choice. */
export function initialReviewChoices(plan: WorkspaceReviewPlan): WorkspaceReviewChoices {
  const choices: Record<string, FileDecision> = Object.create(null);
  for (const file of plan.files) {
    if (file.status === 'ready') choices[file.path] = 'take-incoming';
    else if (file.status === 'merge-ready') choices[file.path] = 'take-merged';
    else if (file.status === 'already-applied') choices[file.path] = 'keep-local';
  }
  const entry = plan.entry.status === 'conflict' ? undefined : plan.entry.status === 'ready'
    ? 'take-entry' : 'keep-entry';
  return { files: choices, entry };
}

export function chooseReviewFile(
  plan: WorkspaceReviewPlan, current: WorkspaceReviewChoices, path: string, choice?: FileDecision,
): WorkspaceReviewChoices {
  const row = plan.files.find(file => file.path === path);
  if (!row || (choice && !row.available.includes(choice))) return current;
  const next: Record<string, FileDecision> = Object.assign(Object.create(null), current.files);
  if (choice) next[path] = choice;
  else delete next[path];
  return { files: next, entry: current.entry };
}

export function chooseReviewEntry(
  plan: WorkspaceReviewPlan, current: WorkspaceReviewChoices, choice?: EntryDecision,
): WorkspaceReviewChoices {
  if (plan.entry.status === 'same' || plan.entry.status === 'already-applied') return current;
  if (choice !== undefined && choice !== 'keep-entry' && choice !== 'take-entry') return current;
  return { files: current.files, entry: choice };
}

/** Explicit 'keep all' gives users a safe way to start with no changes selected. */
export function keepAllReviewChoices(plan: WorkspaceReviewPlan): WorkspaceReviewChoices {
  const choices: Record<string, FileDecision> = Object.create(null);
  for (const row of plan.files) choices[row.path] = 'keep-local';
  return { files: choices, entry: 'keep-entry' };
}

export function unresolvedReviewChoices(
  plan: WorkspaceReviewPlan, choices: WorkspaceReviewChoices,
): { paths: string[]; entry: boolean } {
  return {
    paths: plan.files.filter(row => !row.available.includes(choices.files[row.path])).map(row => row.path),
    entry: !choices.entry || !['take-entry', 'keep-entry'].includes(choices.entry),
  };
}

function actionOf(before: string | null, after: string | null): ReviewSelection['action'] {
  if (before === after) return 'unchanged';
  if (before === null) return 'add';
  if (after === null) return 'delete';
  return 'replace';
}

function getDecisionText(row: FileReview, decision: FileDecision): string | null {
  if (decision === 'keep-local') return row.current;
  if (decision === 'take-incoming') return row.after;
  if (row.textMerge?.kind !== 'merged') throw new TypeError('No independently merged source for this path.');
  return row.textMerge.text;
}

function measuredWorkspace(workspace: Workspace): number {
  return Object.values(workspace.files).reduce((sum, text) => sum + bytes(text), 0);
}

/**
 * Materialize a candidate only from a previously reviewed exact baseline.
 * The state can change through editor, import, undo or collaborator-like tab
 * events. Compare complete source and entrypoint again before any write.
 */
export function materializeWorkspaceReview(
  live: Workspace,
  plan: WorkspaceReviewPlan,
  choices: WorkspaceReviewChoices,
): ReviewResult<ReviewApplication> {
  const invalid = validateWorkspace(live);
  if (invalid) return reviewError('invalid-workspace', invalid);
  if (!sameWorkspaceContents(live, plan.baseline)) {
    return reviewError('invalid-workspace', 'Workspace changed after the preview. Reopen the review before applying changes.');
  }
  const allowedPaths = new Set(plan.files.map(file => file.path));
  if (Object.keys(choices.files).some(path => !validPath(path) || !allowedPaths.has(path))) {
    return reviewError('wrong-shape', 'The reviewed selection contains a path outside the change set.');
  }
  const unresolved = unresolvedReviewChoices(plan, choices);
  if (unresolved.paths.length || unresolved.entry) {
    return reviewError('wrong-shape', 'Resolve each file and the entrypoint choice before applying.');
  }
  if ((plan.entry.status === 'same' || plan.entry.status === 'already-applied') && choices.entry !== 'keep-entry') {
    return reviewError('entry', 'The entrypoint is already settled in the current workspace.');
  }
  const files: Record<string, string> = Object.assign(Object.create(null), live.files);
  const selections: ReviewSelection[] = [];
  const changedPaths: string[] = [];
  for (const row of plan.files) {
    const decision = choices.files[row.path];
    if (!row.available.includes(decision)) {
      return reviewError('wrong-shape', 'A file selection is no longer available: ' + row.path);
    }
    const selected = getDecisionText(row, decision);
    const action = actionOf(row.current, selected);
    if (action !== 'unchanged') {
      if (selected === null) delete files[row.path];
      else files[row.path] = selected;
      changedPaths.push(row.path);
    }
    selections.push(Object.freeze({ path: row.path, decision, action }));
  }
  const entry = choices.entry === 'take-entry' ? plan.entry.incoming : live.entry;
  if (!Object.hasOwn(files, entry)) {
    return reviewError('entry', 'The selected actions remove the chosen entrypoint. Keep that file or choose the proposed entrypoint.');
  }
  const next: Workspace = { files, entry };
  const problem = validateWorkspace(next);
  if (problem) return reviewError('invalid-workspace', problem);
  return reviewOk(Object.freeze({
    workspace: snapshot(next),
    selections: Object.freeze(selections),
    changedPaths: Object.freeze(changedPaths),
    entryChanged: live.entry !== next.entry,
    beforeBytes: measuredWorkspace(live),
    afterBytes: measuredWorkspace(next),
  }));
}
