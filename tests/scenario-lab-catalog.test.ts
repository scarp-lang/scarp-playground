import { describe, expect, it } from 'vitest';
import {
  addScenarioCase, appendTemplatedScenarios, moveScenarioRow, newScenarioCatalog,
  parseScenarioCatalog, scenarioBudget, serializeScenarioCatalog, validateScenarioCatalog,
} from '../src/scenario-lab/catalog';

describe('Scenario Lab input definitions',()=>{
  it('round-trips an input-only file and rejects attempted source or result fields',()=>{
    const catalog=newScenarioCatalog();
    const file=serializeScenarioCatalog(catalog);
    expect(file.ok && parseScenarioCatalog(file.value)).toEqual({ok:true,value:catalog});
    expect(validateScenarioCatalog({...catalog,source:{'main.srp':'print(1);'}})).toMatchObject({code:'wrong-shape'});
    expect(validateScenarioCatalog({
      ...catalog,cases:[{...catalog.cases[0],expected:'not a catalog field'}],
    })).toMatchObject({code:'wrong-shape'});
  });
  it('expands literal value lines only in buffered input, preserving spaces and markers in values',()=>{
    const r=appendTemplatedScenarios(newScenarioCatalog(),{
      labelPrefix:'Boundary',stdinTemplate:'before\n{{value}}\nafter\n',values:' 2 \n{{value}}\n',prompts:true,
    });
    if(!r.ok) throw new Error(r.error);
    expect(r.value.cases.map(row=>row.stdin)).toEqual(['','before\n 2 \nafter\n','before\n{{value}}\nafter\n']);
    expect(scenarioBudget(r.value)).toMatchObject({rows:3,promptRows:2,emptyRows:1});
  });
  it('bounds individual and aggregate bytes and refuses duplicate identities',()=>{
    const start=newScenarioCatalog();
    expect(validateScenarioCatalog({...start,cases:[start.cases[0],start.cases[0]]})).toMatchObject({code:'duplicate'});
    expect(validateScenarioCatalog({...start,cases:[{...start.cases[0],stdin:'\ud800'}]}))
      .toMatchObject({code:'too-large'});
    expect(validateScenarioCatalog({...start,cases:[1,2,3,4,5].map(i=>({
      id:'case-'+i,label:'Case '+i,prompts:false,stdin:'x'.repeat(16384),
    }))})).toMatchObject({code:'too-large'});
  });
  it('keeps case IDs stable while moving rows',()=>{
    const added=addScenarioCase(newScenarioCatalog());
    if(!added.ok) throw new Error(added.error);
    const reordered=moveScenarioRow(added.value,'case-2',-1);
    expect(reordered.ok && reordered.value.cases.map(x=>x.id)).toEqual(['case-2','case-1']);
  });
});
