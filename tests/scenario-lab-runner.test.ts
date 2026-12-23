import { describe, expect, it } from 'vitest';
import { compareScenarioRuns, firstScenarioDifference, scenarioExcerpt } from '../src/scenario-lab/comparison';
import { newScenarioCatalog } from '../src/scenario-lab/catalog';
import { createScenarioRunPlan, runScenarioMatrix } from '../src/scenario-lab/runner';

const before = { entry: 'main.srp', files: { 'main.srp': 'base' } };
const after = { entry: 'main.srp', files: { 'main.srp': 'changed' } };
const ok = (stdout: string, stderr = '') => ({ ok: true, stdout, stderr });
function plan() {
  const r=createScenarioRunPlan(before,after,newScenarioCatalog(),['case-1']);
  if(!r.ok) throw new Error(r.error);
  return r.value;
}

describe('Scenario Lab exact comparisons',()=>{
  it('compares full outputs, not their clipped matching previews',()=>{
    const prefix='x'.repeat(4000);
    const r=compareScenarioRuns(ok(prefix+'a'),ok(prefix+'b'),'all-output');
    expect(r.status).toBe('changed');
    expect(r.baseline.stdout.excerpt).toBe(r.candidate.stdout.excerpt);
    expect(r.differences[0]).toMatchObject({prefixScalars:4000,column:4001,baselineToken:'a'});
  });
  it('locates differences by Unicode scalar and never clips a surrogate pair',()=>{
    expect(firstScenarioDifference('stdout','🙂a\r\nB','🙂a\r\nC')).toMatchObject({
      line:2,column:1,prefixScalars:4,baselineToken:'B',candidateToken:'C',
    });
    expect(scenarioExcerpt('🙂a',3)).toEqual({bytes:5,excerpt:'',clipped:true});
    expect(scenarioExcerpt('🙂a',4)).toEqual({bytes:5,excerpt:'🙂',clipped:true});
  });
  it('separates policies and infrastructure failures',()=>{
    expect(compareScenarioRuns(ok('x','Old'),ok('x','New'),'stdout-only').status).toBe('unchanged');
    expect(compareScenarioRuns(ok('x','Old'),ok('x','New'),'all-output').differences[0].channel).toBe('stderr');
    const failure={ok:false,stdout:'',stderr:'',error:'worker failed'};
    expect(compareScenarioRuns(failure,failure,'outcome-only').status).toBe('inconclusive');
  });
  it('runs serially against two detached revisions and records incomplete pairs on cancellation',async()=>{
    const p=plan();const log:string[]=[];
    const live = await runScenarioMatrix(p,async workspace=>{
      log.push(workspace.files['main.srp']);
      return ok(workspace.files['main.srp']);
    },new AbortController().signal);
    expect(log).toEqual(['base','changed']);
    expect(live).toMatchObject({finishedRuns:2,state:'complete',rows:[{comparison:{status:'changed'}}]});
    const abort=new AbortController();
    const incomplete=await runScenarioMatrix(p,async ()=>ok('valid'),abort.signal,progress=>{
      if(progress.side==='candidate') abort.abort();
    });
    expect(incomplete).toMatchObject({finishedRuns:1,state:'cancelled',rows:[],unpaired:[{id:'case-1'}]});
  });
});
