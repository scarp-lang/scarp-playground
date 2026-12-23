import { describe, expect, it } from 'vitest';
import { applyReviewEdits, mergeReviewText, reviewTextEdits, splitExactLines } from '../src/workspace-review/line-merge';

describe('conservative workspace review line merge', () => {
  it('preserves CR, CRLF, Unicode, empty lines and unterminated files', () => {
    expect(splitExactLines('a\r\n\r🙂\nlast')).toEqual(['a\r\n', '\r', '🙂\n', 'last']);
    expect(splitExactLines('')).toEqual([]);
    expect(splitExactLines('\n')).toEqual(['\n']);
  });

  it('replays deletions, mixed newline edits and insertions exactly', () => {
    const before = 'head\nremove\r\nkeep\r\nfoot';
    const after = 'head\nkeep\r\ninsert\nfoot\n';
    const changes = reviewTextEdits(before, after);
    if (!changes.ok) throw new Error(changes.reason);
    expect(applyReviewEdits(before, changes.edits)).toBe(after);
    expect(applyReviewEdits('abc', [{ start: 0, end: 2, replacement: [] }])).toBeNull();
  });

  it('combines independent replacements and exactly identical shared edits', () => {
    const base = 'north\nsame\nsouth\n';
    const merged = mergeReviewText(base, 'NORTH\nSAME\nsouth\n', 'north\nsame\nSOUTH\n');
    expect(merged).toMatchObject({ kind: 'merged', text: 'NORTH\nSAME\nSOUTH\n' });
    const shared = mergeReviewText(
      'left\nbar\nmiddle\nbreak\nright\n',
      'LEFT\nbar\nMIDDLE\nbreak\nright\n',
      'left\nbar\nMIDDLE\nbreak\nRIGHT\n',
    );
    expect(shared).toMatchObject({
      kind: 'merged', text: 'LEFT\nbar\nMIDDLE\nbreak\nRIGHT\n', commonGroups: 1,
    });
  });

  it('reports contested edits, competing EOF inserts and inserts on a replacement boundary', () => {
    expect(mergeReviewText('top\nitem\nend\n', 'top\nblue\nend\n', 'top\nred\nend\n'))
      .toMatchObject({ kind: 'conflict', conflicts: [{ start: 1, end: 2 }] });
    expect(mergeReviewText('head\n', 'head\nleft\n', 'head\nright\n')).toMatchObject({ kind: 'conflict' });
    expect(mergeReviewText('a\nb\nc\n', 'a\ninsert\nb\nc\n', 'a\nB\nc\n'))
      .toMatchObject({ kind: 'conflict' });
  });

  it('honors line, memory, scalar and result quotas', () => {
    expect(splitExactLines('\n'.repeat(4097))).toBeNull();
    const left = Array.from({ length: 900 }, (_, i) => 'line-' + i).join('\n');
    const right = Array.from({ length: 900 }, (_, i) => 'other-' + i).join('\n');
    expect(reviewTextEdits(left, right)).toEqual({ ok: false, reason: 'matrix' });
    expect(reviewTextEdits('good', '\ud800')).toEqual({ ok: false, reason: 'invalid-text' });
    const middle = 'a\npivot\nb\n';
    const a = 'A'.repeat(40_000) + '\npivot\nb\n';
    const b = 'a\npivot\n' + 'B'.repeat(40_000) + '\n';
    expect(mergeReviewText(middle, a, b)).toEqual({ kind: 'unavailable', reason: 'output-limit' });
  });
});
