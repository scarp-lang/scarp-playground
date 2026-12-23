import { describe, expect, it } from 'vitest';
import {
  createReviewBundle, normalizeReviewBundle, parseReviewBundle, reviewInventory,
  serializeReviewBundle, MAX_REVIEW_BYTES,
} from '../src/workspace-review/bundle';

const before = { entry: 'main.srp', files: { 'main.srp': 'before\r\n', 'lib/old.srp': '' } };
const after = { entry: 'main.srp', files: { 'lib/new.srp': '', 'main.srp': 'after\n' } };
const metadata = { title: 'Review Unicode: café', note: 'Line 1\nLine 2' };
function bundle() {
  const r = createReviewBundle(before, after, metadata);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

describe('workspace change review bundles', () => {
  it('distinguishes a deleted file from empty source and preserves line endings', () => {
    const result = bundle();
    expect(result.changes).toEqual([
      { path: 'lib/new.srp', before: null, after: '' },
      { path: 'lib/old.srp', before: '', after: null },
      { path: 'main.srp', before: 'before\r\n', after: 'after\n' },
    ]);
    expect(reviewInventory(result)).toEqual({
      added: 1, edited: 1, removed: 1, beforeBytes: 8, afterBytes: 6, changesEntry: false,
    });
    const serialized = serializeReviewBundle(result);
    if (!serialized.ok) throw new Error(serialized.error);
    expect(parseReviewBundle(serialized.value)).toEqual({ ok: true, value: result });
  });

  it('accepts entry-only changes, rejects empty reviews, and does not export unchanged source', () => {
    const left = { ...before, files: { ...before.files, 'private.srp': 'hidden' } };
    const right = { ...left, entry: 'lib/old.srp' };
    const review = createReviewBundle(left, right, metadata);
    expect(review.ok && review.value.changes).toEqual([]);
    const encoded = review.ok && serializeReviewBundle(review.value);
    expect(encoded && encoded.ok && encoded.value).not.toContain('hidden');
    expect(createReviewBundle(left, left, metadata)).toMatchObject({ code: 'empty' });
  });

  it('refuses repeated paths, unknown fields, invalid source sides, traversal and incomplete targets', () => {
    const b = bundle();
    expect(normalizeReviewBundle({ ...b, changes: [b.changes[0], b.changes[0]] }))
      .toMatchObject({ code: 'duplicate' });
    expect(normalizeReviewBundle({ ...b, rawInput: 'private' })).toMatchObject({ code: 'wrong-shape' });
    expect(normalizeReviewBundle({ ...b, changes: [{ path: '../../main.srp', before: '', after: 'x' }] }))
      .toMatchObject({ code: 'invalid-path' });
    expect(normalizeReviewBundle({ ...b, changes: [{ path: 'x.srp', before: null, after: '\ud800' }] }))
      .toMatchObject({ code: 'too-large' });
    expect(normalizeReviewBundle({ ...b, changes: [{ path: 'main.srp', before: 'x', after: null }] }))
      .toMatchObject({ code: 'entry' });
  });

  it('checks bounds before parsing and keeps valid large escaped source transportable', () => {
    expect(parseReviewBundle(' '.repeat(MAX_REVIEW_BYTES + 1))).toMatchObject({ code: 'too-large' });
    expect(parseReviewBundle('{')).toMatchObject({ code: 'bad-json' });
    const heavy = { entry: 'main.srp', files: { 'main.srp': '\u0001'.repeat(65536) } };
    const b = createReviewBundle(before, heavy, metadata);
    expect(b.ok && serializeReviewBundle(b.value).ok).toBe(true);
  });

  it('normalizes output order and keeps the review detached', () => {
    const b = bundle();
    const flipped = { ...b, changes: b.changes.slice().reverse().map(item => ({ ...item })) };
    const checked = normalizeReviewBundle(flipped);
    flipped.changes[0].after = 'changed later';
    expect(checked).toEqual({ ok: true, value: b });
    expect(Object.isFrozen(b.changes[0])).toBe(true);
  });
});
