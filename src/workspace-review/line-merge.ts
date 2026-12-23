import { measureUtf8 } from '../utf8';
import { MAX_FILE_BYTES } from '../workspace';

export const MAX_MERGE_LINES = 4096;
export const MAX_MERGE_MATRIX_CELLS = 650_000;
export const MAX_MERGE_EDIT_GROUPS = 160;
export const MAX_REPORTED_CONFLICTS = 16;

export type TextEdit = Readonly<{
  start: number;
  end: number;
  replacement: readonly string[];
}>;

export type MergeConflict = Readonly<{
  start: number;
  end: number;
  local: TextEdit;
  incoming: TextEdit;
}>;

export type TextEdits =
  | { ok: true; edits: readonly TextEdit[]; originalLines: number; editedLines: number }
  | { ok: false; reason: 'invalid-text' | 'lines' | 'matrix' | 'fragmented' };

export type TextMerge =
  | { kind: 'merged'; text: string; localGroups: number; incomingGroups: number; commonGroups: number }
  | { kind: 'conflict'; conflicts: readonly MergeConflict[]; hiddenConflicts: number }
  | { kind: 'unavailable'; reason: 'invalid-text' | 'lines' | 'matrix' | 'fragmented' | 'output-limit' };

type Range = {
  prefix: number;
  leftEnd: number;
  rightEnd: number;
};

function legalText(text: string): boolean {
  return typeof text === 'string' && measureUtf8(text, MAX_FILE_BYTES).ok;
}

/** Keep every actual delimiter with the line it terminates. No phantom EOF line. */
export function splitExactLines(text: string, limit = MAX_MERGE_LINES): string[] | null {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_MERGE_LINES) return null;
  if (!legalText(text)) return null;
  const lines: string[] = [];
  let start = 0;
  for (let end = 0; end < text.length; end++) {
    const code = text.charCodeAt(end);
    if (code !== 10 && code !== 13) continue;
    if (code === 13 && text.charCodeAt(end + 1) === 10) end++;
    if (lines.length >= limit) return null;
    lines.push(text.slice(start, end + 1));
    start = end + 1;
  }
  if (start < text.length) {
    if (lines.length >= limit) return null;
    lines.push(text.slice(start));
  }
  return lines;
}

function trimming(left: readonly string[], right: readonly string[]): Range {
  let prefix = 0;
  let leftEnd = left.length;
  let rightEnd = right.length;
  while (prefix < leftEnd && prefix < rightEnd && left[prefix] === right[prefix]) prefix++;
  while (leftEnd > prefix && rightEnd > prefix && left[leftEnd - 1] === right[rightEnd - 1]) {
    leftEnd--;
    rightEnd--;
  }
  return { prefix, leftEnd, rightEnd };
}

function finished(
  edits: readonly TextEdit[], left: readonly string[], right: readonly string[],
): TextEdits {
  return {
    ok: true,
    edits,
    originalLines: left.length,
    editedLines: right.length,
  };
}

function findEditGroups(left: readonly string[], right: readonly string[]): TextEdits {
  const { prefix, leftEnd, rightEnd } = trimming(left, right);
  const leftCount = leftEnd - prefix;
  const rightCount = rightEnd - prefix;
  if (leftCount === 0 && rightCount === 0) return finished([], left, right);
  if (leftCount === 0 || rightCount === 0) {
    return finished([{
      start: prefix,
      end: leftEnd,
      replacement: right.slice(prefix, rightEnd),
    }], left, right);
  }

  const width = rightCount + 1;
  const cells = (leftCount + 1) * width;
  if (cells > MAX_MERGE_MATRIX_CELLS) return { ok: false, reason: 'matrix' };
  const common = new Uint16Array(cells);
  for (let i = leftCount - 1; i >= 0; i--) {
    const current = i * width;
    for (let j = rightCount - 1; j >= 0; j--) {
      common[current + j] = left[prefix + i] === right[prefix + j]
        ? common[current + width + j + 1] + 1
        : Math.max(common[current + width + j], common[current + j + 1]);
    }
  }

  const edits: TextEdit[] = [];
  let i = 0;
  let j = 0;
  let firstLeft = -1;
  let firstRight = -1;
  function flush(): boolean {
    if (firstLeft < 0) return true;
    if (edits.length >= MAX_MERGE_EDIT_GROUPS) return false;
    edits.push({
      start: prefix + firstLeft,
      end: prefix + i,
      replacement: right.slice(prefix + firstRight, prefix + j),
    });
    firstLeft = -1;
    firstRight = -1;
    return true;
  }
  while (i < leftCount || j < rightCount) {
    if (i < leftCount && j < rightCount && left[prefix + i] === right[prefix + j]) {
      if (!flush()) return { ok: false, reason: 'fragmented' };
      i++;
      j++;
      continue;
    }
    if (firstLeft < 0) {
      firstLeft = i;
      firstRight = j;
    }
    if (j >= rightCount ||
        (i < leftCount && common[(i + 1) * width + j] >= common[i * width + j + 1])) {
      i++;
    } else {
      j++;
    }
  }
  if (!flush()) return { ok: false, reason: 'fragmented' };
  return finished(edits, left, right);
}

/** Bounded exact edits, suitable for review. No line-ending normalization. */
export function reviewTextEdits(original: string, revised: string): TextEdits {
  if (!legalText(original) || !legalText(revised)) return { ok: false, reason: 'invalid-text' };
  const a = splitExactLines(original);
  const b = splitExactLines(revised);
  if (!a || !b) return { ok: false, reason: 'lines' };
  return findEditGroups(a, b);
}

function identicalEdit(a: TextEdit, b: TextEdit): boolean {
  return a.start === b.start && a.end === b.end &&
    a.replacement.length === b.replacement.length &&
    a.replacement.every((line, index) => line === b.replacement[index]);
}

/**
 * Adjacent nonempty replacements are compatible. Insertions on either
 * boundary of a replacement are treated as overlapping deliberately, since
 * it may be unclear whether the author meant to attach them to removed text.
 */
function overlaps(a: TextEdit, b: TextEdit): boolean {
  if (a.start === a.end) return a.start >= b.start && a.start <= b.end;
  if (b.start === b.end) return b.start >= a.start && b.start <= a.end;
  return a.start < b.end && b.start < a.end;
}

export function applyReviewEdits(original: string, edits: readonly TextEdit[]): string | null {
  if (!Array.isArray(edits) || edits.length > MAX_MERGE_EDIT_GROUPS * 2) return null;
  const lines = splitExactLines(original);
  if (!lines) return null;
  let cursor = 0;
  let previous: TextEdit | null = null;
  let provisionalBytes = 0;
  const output: string[] = [];

  for (const edit of edits) {
    if (!edit || !Number.isSafeInteger(edit.start) || !Number.isSafeInteger(edit.end) ||
        edit.start < cursor || edit.end < edit.start || edit.end > lines.length ||
        !Array.isArray(edit.replacement) || edit.replacement.length > MAX_MERGE_LINES ||
        (previous && overlaps(previous, edit))) return null;
    output.push(...lines.slice(cursor, edit.start));
    for (let i = cursor; i < edit.start; i++) provisionalBytes += lines[i].length;
    for (const item of edit.replacement) {
      if (typeof item !== 'string' || item.length > MAX_FILE_BYTES) return null;
      provisionalBytes += item.length;
      // A UTF-16 unit cannot account for less than a UTF-8 byte in valid text.
      if (provisionalBytes > MAX_FILE_BYTES) return null;
      output.push(item);
    }
    previous = edit;
    cursor = edit.end;
  }
  output.push(...lines.slice(cursor));
  const rendered = output.join('');
  return legalText(rendered) ? rendered : null;
}

const present = (text: string) => ({ kind: 'merged', text, localGroups: 0, incomingGroups: 0, commonGroups: 0 } as const);

/**
 * Apply both revisions only if each can be reproduced from the same base
 * and their changed line regions are independent. Invalid or expensive input
 * fails closed. Conflicts are returned as data, never inserted into a source.
 */
export function mergeReviewText(base: string, local: string, incoming: string): TextMerge {
  if (!legalText(base) || !legalText(local) || !legalText(incoming)) {
    return { kind: 'unavailable', reason: 'invalid-text' };
  }
  if (local === incoming || base === incoming) return present(local);
  if (base === local) return present(incoming);

  const localPlan = reviewTextEdits(base, local);
  if (!localPlan.ok) return { kind: 'unavailable', reason: localPlan.reason };
  const remotePlan = reviewTextEdits(base, incoming);
  if (!remotePlan.ok) return { kind: 'unavailable', reason: remotePlan.reason };
  // A replay check prevents a lossy split or invalid alignment from becoming a merge.
  if (applyReviewEdits(base, localPlan.edits) !== local ||
      applyReviewEdits(base, remotePlan.edits) !== incoming) {
    return { kind: 'unavailable', reason: 'invalid-text' };
  }

  const duplicates = new Set<TextEdit>();
  const conflicts: MergeConflict[] = [];
  let count = 0;
  for (const a of localPlan.edits) {
    for (const b of remotePlan.edits) {
      if (a.end < b.start) break;
      if (!overlaps(a, b)) continue;
      if (identicalEdit(a, b)) duplicates.add(b);
      else {
        count++;
        if (conflicts.length < MAX_REPORTED_CONFLICTS) {
          conflicts.push({
            start: Math.min(a.start, b.start),
            end: Math.max(a.end, b.end),
            local: a,
            incoming: b,
          });
        }
      }
    }
  }
  if (count > 0) {
    return { kind: 'conflict', conflicts, hiddenConflicts: count - conflicts.length };
  }
  const combined = [
    ...localPlan.edits,
    ...remotePlan.edits.filter(edit => !duplicates.has(edit)),
  ].sort((a, b) => a.start - b.start || a.end - b.end);
  const text = applyReviewEdits(base, combined);
  return text === null ? { kind: 'unavailable', reason: 'output-limit' } : {
    kind: 'merged',
    text,
    localGroups: localPlan.edits.length,
    incomingGroups: remotePlan.edits.length,
    commonGroups: duplicates.size,
  };
}
