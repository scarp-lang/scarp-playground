import { measureUtf8 } from '../utf8';
import { MAX_FILE_BYTES, MAX_FILES, MAX_TOTAL_BYTES, validPath, validateWorkspace } from '../workspace';
import type { Workspace } from '../workspace';

export const REVIEW_FORMAT = 'scarp-playground-change-review';
export const REVIEW_VERSION = 1;
export const MAX_REVIEW_TITLE_BYTES = 100;
export const MAX_REVIEW_NOTE_BYTES = 1200;
export const MAX_REVIEW_CHANGES = MAX_FILES * 2;
// Two bounded source inventories can expand by at most sixfold in JSON.
export const MAX_REVIEW_BYTES = MAX_TOTAL_BYTES * 12 + 16384;

export type ReviewChange = Readonly<{
  path: string;
  before: string | null;
  after: string | null;
}>;

export type ReviewBundle = Readonly<{
  format: typeof REVIEW_FORMAT;
  version: typeof REVIEW_VERSION;
  title: string;
  note: string;
  baseEntry: string;
  proposedEntry: string;
  changes: readonly ReviewChange[];
}>;

export type ReviewErrorCode =
  | 'bad-json' | 'bad-version' | 'wrong-shape' | 'metadata' | 'invalid-path'
  | 'duplicate' | 'empty' | 'too-large' | 'entry' | 'invalid-workspace';

export type ReviewResult<T> = { ok: true; value: T } | {
  ok: false;
  code: ReviewErrorCode;
  error: string;
};

export function reviewError(code: ReviewErrorCode, error: string): ReviewResult<never> {
  return { ok: false, code, error };
}

export function reviewOk<T>(value: T): ReviewResult<T> {
  return { ok: true, value };
}

function plainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key));
}

function singleLineTitle(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.trim() === value &&
    !/[\u0000-\u001f\u007f\u2028\u2029]/u.test(value) &&
    measureUtf8(value, MAX_REVIEW_TITLE_BYTES).ok;
}

function validNote(value: unknown): value is string {
  return typeof value === 'string' && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value) &&
    measureUtf8(value, MAX_REVIEW_NOTE_BYTES).ok;
}

function validSource(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && measureUtf8(value, MAX_FILE_BYTES).ok);
}

function sourceBytes(value: string | null): number {
  if (value === null) return 0;
  const checked = measureUtf8(value, MAX_FILE_BYTES);
  // Callers first establish a valid scalar encoding and per-file limit.
  if (!checked.ok) throw new TypeError('Invalid source side in a review bundle.');
  return checked.bytes;
}

function byPath(a: ReviewChange, b: ReviewChange): number {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

/**
 * Validate the JSON boundary and detach everything. A file is either
 * absent (null) or present (a string, possibly empty). The two entry paths
 * describe different snapshots, not an instruction to open a host path.
 */
export function normalizeReviewBundle(value: unknown): ReviewResult<ReviewBundle> {
  if (!plainRecord(value) || value.format !== REVIEW_FORMAT || value.version !== REVIEW_VERSION) {
    return reviewError('bad-version', 'Choose a Scarp Playground change review (version 1).');
  }
  if (!exactKeys(value, ['format', 'version', 'title', 'note', 'baseEntry', 'proposedEntry', 'changes'])) {
    return reviewError('wrong-shape', 'The review contains unexpected or missing fields.');
  }
  const { title, note, baseEntry, proposedEntry, changes } = value;
  if (!singleLineTitle(title) || !validNote(note)) {
    return reviewError('metadata', 'Use a single-line title up to 100 UTF-8 bytes and a note up to 1200 bytes.');
  }
  if (!validPath(baseEntry) || !validPath(proposedEntry)) {
    return reviewError('entry', 'Both entrypoints must be valid virtual .srp paths.');
  }
  if (!Array.isArray(changes) || changes.length > MAX_REVIEW_CHANGES) {
    return reviewError('too-large', 'A review supports at most 24 changed paths.');
  }
  const reviewed: ReviewChange[] = [];
  const paths = new Set<string>();
  let beforeFiles = 0;
  let afterFiles = 0;
  let beforeBytes = 0;
  let afterBytes = 0;
  for (const item of changes) {
    if (!plainRecord(item) || !exactKeys(item, ['path', 'before', 'after'])) {
      return reviewError('wrong-shape', 'Each change must contain exactly a path and two source sides.');
    }
    const { path, before, after } = item;
    if (!validPath(path)) return reviewError('invalid-path', 'A changed file must use a virtual .srp path.');
    if (paths.has(path)) return reviewError('duplicate', 'A source path occurs more than once in the review.');
    paths.add(path);
    if (!validSource(before) || !validSource(after)) {
      return reviewError('too-large', 'Every present source must be valid UTF-8 and fit the 64 KiB file limit.');
    }
    if (before === after) {
      return reviewError('empty', 'Unchanged files do not belong in a change review.');
    }
    if (path === baseEntry && before === null) {
      return reviewError('entry', 'The base entrypoint cannot be absent from its recorded source snapshot.');
    }
    if (path === proposedEntry && after === null) {
      return reviewError('entry', 'The proposed entrypoint cannot be absent from its recorded source snapshot.');
    }
    if (before !== null) beforeFiles++;
    if (after !== null) afterFiles++;
    beforeBytes += sourceBytes(before);
    afterBytes += sourceBytes(after);
    if (beforeFiles > MAX_FILES || afterFiles > MAX_FILES ||
        beforeBytes > MAX_TOTAL_BYTES || afterBytes > MAX_TOTAL_BYTES) {
      return reviewError('too-large', 'Each side of a review must fit the normal workspace file and byte budgets.');
    }
    reviewed.push(Object.freeze({ path, before, after }));
  }
  if (reviewed.length === 0 && baseEntry === proposedEntry) {
    return reviewError('empty', 'The two workspaces do not contain any source or entrypoint changes.');
  }
  return reviewOk(Object.freeze({
    format: REVIEW_FORMAT,
    version: REVIEW_VERSION,
    title,
    note,
    baseEntry,
    proposedEntry,
    changes: Object.freeze(reviewed.sort(byPath)),
  }));
}

export function createReviewBundle(
  base: Workspace,
  proposed: Workspace,
  metadata: { title: string; note: string },
): ReviewResult<ReviewBundle> {
  if (validateWorkspace(base) || validateWorkspace(proposed)) {
    return reviewError('invalid-workspace', 'Both source snapshots must be valid Scarp workspaces.');
  }
  const paths = new Set([...Object.keys(base.files), ...Object.keys(proposed.files)]);
  const changes: ReviewChange[] = [];
  for (const path of paths) {
    const before = Object.hasOwn(base.files, path) ? base.files[path] : null;
    const after = Object.hasOwn(proposed.files, path) ? proposed.files[path] : null;
    if (before !== after) changes.push({ path, before, after });
  }
  return normalizeReviewBundle({
    format: REVIEW_FORMAT,
    version: REVIEW_VERSION,
    title: metadata.title,
    note: metadata.note,
    baseEntry: base.entry,
    proposedEntry: proposed.entry,
    changes,
  });
}

export function parseReviewBundle(raw: string): ReviewResult<ReviewBundle> {
  if (typeof raw !== 'string' || !measureUtf8(raw, MAX_REVIEW_BYTES).ok) {
    return reviewError('too-large', 'The change review is too large or contains invalid Unicode.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return reviewError('bad-json', 'Could not read this change review as JSON.');
  }
  return normalizeReviewBundle(parsed);
}

export function serializeReviewBundle(bundle: unknown): ReviewResult<string> {
  const checked = normalizeReviewBundle(bundle);
  if (!checked.ok) return checked;
  const rendered = JSON.stringify(checked.value, null, 2) + '\n';
  return measureUtf8(rendered, MAX_REVIEW_BYTES).ok
    ? reviewOk(rendered)
    : reviewError('too-large', 'The encoded change review does not fit the export limit.');
}

export type ReviewInventory = Readonly<{
  added: number;
  edited: number;
  removed: number;
  beforeBytes: number;
  afterBytes: number;
  changesEntry: boolean;
}>;

export function reviewInventory(bundle: ReviewBundle): ReviewInventory {
  let added = 0;
  let removed = 0;
  let edited = 0;
  let beforeBytes = 0;
  let afterBytes = 0;
  for (const row of bundle.changes) {
    if (row.before === null) added++;
    else if (row.after === null) removed++;
    else edited++;
    beforeBytes += sourceBytes(row.before);
    afterBytes += sourceBytes(row.after);
  }
  return {
    added, edited, removed, beforeBytes, afterBytes,
    changesEntry: bundle.baseEntry !== bundle.proposedEntry,
  };
}
