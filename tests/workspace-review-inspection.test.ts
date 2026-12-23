import { describe, expect, it } from 'vitest';
import { readBoundedUtf8File } from '../src/local-transfer';
import { createReviewBundle } from '../src/workspace-review/bundle';
import {
  inspectVisibleSource, previewWorkspaceReview, summarizeReviewEdits, workspaceReviewSummary,
} from '../src/workspace-review/inspection';
import { createWorkspaceReviewPlan, initialReviewChoices } from '../src/workspace-review/plan';

const live = { entry: 'main.srp', files: {
  'main.srp': 'import "helper.srp" as helper;\r\nprint(1);\n',
  'helper.srp': 'print("do not disclose raw source");\n',
} };
const incoming = { entry: 'main.srp', files: { 'main.srp': live.files['main.srp'] } };
const metadata = { title: 'private title', note: 'private note' };

function plan() {
  const b = createReviewBundle(live,incoming,metadata);
  if(!b.ok) throw new Error(b.error);
  const r = createWorkspaceReviewPlan(live,b.value);
  if(!r.ok) throw new Error(r.error);
  return r.value;
}

describe('bounded review inspection',()=>{
  it('flags introduced import issues and exports metadata without source, notes or title',()=>{
    const p = plan();
    const preview = previewWorkspaceReview(live,p,initialReviewChoices(p));
    if(!preview.ok) throw new Error(preview.error);
    expect(preview.value.requiresAcknowledgement).toBe(true);
    expect(preview.value.findings.newRiskCount).toBeGreaterThan(0);
    const output = workspaceReviewSummary(preview.value);
    expect(output).toContain('helper.srp: delete');
    expect(output).not.toContain('do not disclose raw source');
    expect(output).not.toContain('private note');
    expect(output).not.toContain('private title');
  });

  it('labels invisible text controls without changing the source and shows absent separately',()=>{
    const row={...plan().files[0], current:'left\u202eright\u200b\r\nlast'};
    const source=inspectVisibleSource(row,'current',0);
    expect(source).toMatchObject({state:'visible',lines:[
      {number:1,visible:'left[RLO]right[ZWSP]',eol:'CRLF'},
      {number:2,visible:'last',eol:'none'},
    ]});
    expect(inspectVisibleSource(row,'after',0)).toEqual({state:'absent'});
    expect(summarizeReviewEdits(row)).toMatchObject({available:true,total:1});
  });

  it('rejects malformed UTF-8, excessive bodies and cancelled user file reads',async()=>{
    await expect(readBoundedUtf8File(new Blob(['café']),5)).resolves.toEqual({ok:true,value:'café'});
    await expect(readBoundedUtf8File(new Blob(['café']),4)).resolves.toMatchObject({ok:false});
    await expect(readBoundedUtf8File(new Blob([new Uint8Array([0xc0,0xc1])]),8)).resolves.toMatchObject({ok:false});
    const controller=new AbortController();
    controller.abort();
    await expect(readBoundedUtf8File(new Blob(['a']),8,controller.signal)).resolves.toMatchObject({ok:false});
  });
});
