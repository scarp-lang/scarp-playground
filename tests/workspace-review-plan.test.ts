import { describe, expect, it } from 'vitest';
import { createReviewBundle } from '../src/workspace-review/bundle';
import {
  chooseReviewEntry, chooseReviewFile, createWorkspaceReviewPlan, initialReviewChoices,
  keepAllReviewChoices, materializeWorkspaceReview,
} from '../src/workspace-review/plan';
import type { Workspace } from '../src/workspace';

const base: Workspace = {
  entry: 'main.srp',
  files: { 'main.srp': 'alpha\nmiddle\nomega\n', 'old.srp': 'old text' },
};
const proposed: Workspace = {
  entry: 'main.srp',
  files: { 'main.srp': 'alpha\nmiddle\nOMEGA\n', 'next.srp': '' },
};
const metadata = { title: 'Review', note: '' };

function makePlan(current: Workspace, initial = base, target = proposed) {
  const b = createReviewBundle(initial, target, metadata);
  if (!b.ok) throw new Error(b.error);
  const p = createWorkspaceReviewPlan(current, b.value);
  if (!p.ok) throw new Error(p.error);
  return p.value;
}

describe('interactive workspace review plan', () => {
  it('preserves unrelated local files while applying independent selections', () => {
    const live = {
      ...base, files: { ...base.files, 'main.srp': 'ALPHA\nmiddle\nomega\n', 'untracked.srp': 'keep' },
    };
    const p = makePlan(live);
    expect(p.files.map(x => [x.path, x.status])).toEqual([
      ['main.srp', 'merge-ready'], ['next.srp', 'ready'], ['old.srp', 'ready'],
    ]);
    const r = materializeWorkspaceReview(live, p, initialReviewChoices(p));
    if (!r.ok) throw new Error(r.error);
    expect({ ...r.value.workspace.files }).toEqual({
      'main.srp': 'ALPHA\nmiddle\nOMEGA\n', 'next.srp': '', 'untracked.srp': 'keep',
    });
  });

  it('requires explicit choices for conflicts, and never silently replaces local edits', () => {
    const live = { ...base, files: { ...base.files, 'old.srp': 'locally modified' } };
    const p = makePlan(live);
    const choices = initialReviewChoices(p);
    expect(choices.files['old.srp']).toBeUndefined();
    expect(materializeWorkspaceReview(live, p, choices)).toMatchObject({ ok: false });
    const revised = chooseReviewFile(p, choices, 'old.srp','keep-local');
    const applied = materializeWorkspaceReview(live, p, revised);
    expect(applied.ok && applied.value.workspace.files['old.srp']).toBe('locally modified');
  });

  it('blocks stale preview, unsupplied entry files and unknown selections', () => {
    const target = { entry: 'other.srp', files: { 'other.srp': '' } };
    const p = makePlan(base,base,target);
    const first = initialReviewChoices(p);
    expect(materializeWorkspaceReview(
      { ...base, files: { ...base.files, 'other.srp': 'new local source' } }, p, first,
    )).toMatchObject({ ok: false, error: expect.stringContaining('changed') });
    expect(materializeWorkspaceReview(base,p,chooseReviewEntry(p,first,'keep-entry')))
      .toMatchObject({ ok: false, code: 'entry' });
    expect(materializeWorkspaceReview(base,p,{...first, files:{...first.files,'bad.srp':'take-incoming'}}))
      .toMatchObject({ ok: false, code: 'wrong-shape' });
  });

  it('makes a keep-all review a true no-op even when the entrypoint differs', () => {
    const p = makePlan(base,base,{entry:'next.srp',files:{'next.srp':''}});
    const r = materializeWorkspaceReview(base,p,keepAllReviewChoices(p));
    expect(r).toMatchObject({ok:true,value:{changedPaths:[],entryChanged:false}});
  });
});
