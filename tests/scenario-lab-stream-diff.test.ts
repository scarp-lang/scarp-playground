import { describe, expect, it } from 'vitest';
import { compareScenarioRuns } from '../src/scenario-lab/comparison';
import { buildStreamDiff, changesText, streamDiffPage } from '../src/scenario-lab/stream-diff';

const output = (stdout: string) => ({ok:true,stdout,stderr:''});

describe('Scenario Lab retained output diff',()=>{
  it('numbers both sides and preserves the original CRLF rows',()=>{
    const r = compareScenarioRuns(
      output('start\r\nbefore\r\nend\n'),
      output('start\r\nafter\r\nend\n'),
      'all-output',
    );
    const view = buildStreamDiff(r,'stdout',1);
    expect(view?.rows.map(x=>[x.kind,x.baselineLine,x.candidateLine,x.text])).toEqual([
      ['context',1,1,'start\r\n'],
      ['before',2,null,'before\r\n'],
      ['after',null,2,'after\r\n'],
      ['context',3,3,'end\n'],
    ]);
    expect(view && streamDiffPage(view,0,true).rows.map(x=>x.kind)).toEqual(['before','after']);
    expect(view && changesText(view)).toContain('- before\r\n+ after\r\n');
  });
  it('never hides a full-stream difference beyond the clipped display',()=>{
    const prefix = 'x'.repeat(3500);
    const r = compareScenarioRuns(output(prefix+'A'),output(prefix+'B'),'all-output');
    const view = buildStreamDiff(r,'stdout',2);
    expect(view).toMatchObject({
      excerptEqual:true,baselineTruncated:true,candidateTruncated:true,difference:{channel:'stdout',column:3501},
    });
    expect(view && changesText(view)).toContain('not complete');
  });
});
