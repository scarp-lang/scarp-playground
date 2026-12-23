import { describe, expect, it } from 'vitest';
import { newScenarioCatalog } from '../src/scenario-lab/catalog';
import { createScenarioRunPlan, runScenarioMatrix } from '../src/scenario-lab/runner';
import { reduceScenarioInput } from '../src/scenario-lab/reduce-input';

const base={entry:'main.srp',files:{'main.srp':'baseline'}};
const candidate={entry:'main.srp',files:{'main.srp':'candidate'}};
function plan() {
  const catalog=newScenarioCatalog();
  const next=createScenarioRunPlan(base,candidate,{
    ...catalog,cases:[{...catalog.cases[0],stdin:'filler\r\ncritical\r\nfiller\n'}],
  },['case-1']);
  if(!next.ok) throw new Error(next.error);
  return next.value;
}

describe('Scenario Lab bounded input minimization',()=>{
  it('keeps the observed stream witness and preserves exactly the remaining CRLF line',async()=>{
    const p=plan();
    const executor: Parameters<typeof runScenarioMatrix>[1]=async (source,_sig,input)=>({
      ok:true,stdout:source.files['main.srp']==='candidate'&&input.includes('critical') ? 'different' : 'same',
      stderr:'',
    });
    const first=await runScenarioMatrix(p,executor,new AbortController().signal);
    const r=await reduceScenarioInput(p,first,'case-1',(trial,signal)=>runScenarioMatrix(trial,executor,signal),
      new AbortController().signal);
    expect(r).toMatchObject({state:'reduced',input:'critical\r\n',originalLines:3,lines:1});
    expect(r.comparedPairs).toBeLessThanOrEqual(9);
    expect(p.cases[0].stdin).toBe('filler\r\ncritical\r\nfiller\n');
  });

  it('does not accept a minimization when the original exact comparison is no longer reproducible',async()=>{
    const p=plan();
    const first=await runScenarioMatrix(p,async(source)=>({
      ok:true,stdout:source.files['main.srp'],stderr:'',
    }),new AbortController().signal);
    const r=await reduceScenarioInput(p,first,'case-1',(trial,signal)=>
      runScenarioMatrix(trial,async()=>({ok:true,stdout:'now identical',stderr:''}),signal),
    new AbortController().signal);
    expect(r).toMatchObject({state:'not-reproducible',input:p.cases[0].stdin,comparedPairs:1});
  });
});
