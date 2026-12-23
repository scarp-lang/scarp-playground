import { useEffect, useMemo, useRef, useState } from 'react';
import { downloadLocalText } from '../local-transfer';
import { MAX_PROGRAM_INPUT_BYTES } from '../runner/limits';
import { sameWorkspaceContents } from '../session-safety';
import type { Workspace } from '../workspace';
import {
  canReduceScenario, explainReduction, MAX_REDUCTION_DURATION_MS, MAX_REDUCTION_PAIRS,
  type ReductionProgress, type ReductionResult,
} from './reduce-input';
import type { ScenarioRunPlan, ScenarioRunReport } from './runner';

export type ExecuteInputReduction = (
  plan: ScenarioRunPlan,
  report: ScenarioRunReport,
  caseId: string,
  onProgress: (progress: ReductionProgress)=>void,
)=>Promise<ReductionResult | null>;

type Props = {
  plan: ScenarioRunPlan;
  report: ScenarioRunReport;
  candidate: Workspace;
  busy: boolean;
  canReplay: boolean;
  canAdd: boolean;
  onExecute: ExecuteInputReduction;
  onStop: ()=>void;
  onAdd: (stdin: string, prompts: boolean)=>boolean;
};

function witnessLabel(result: ReductionResult): string {
  if (!result.witness) return 'No stable witness was established.';
  if (result.witness.kind === 'streams') {
    return 'Observed change in ' + result.witness.channels.join(' and ') + '.';
  }
  return 'Ordered compiler outcomes: ' +
    (result.witness.baselineCode ?? 'success') + ' → ' +
    (result.witness.candidateCode ?? 'success') + '.';
}

function isUseful(result: ReductionResult) {
  return (result.state === 'reduced' || result.state === 'budget') &&
    result.input !== result.original && result.bytes < result.originalBytes &&
    result.lines < result.originalLines && result.witness !== null;
}

function countLabel(n: number, noun: string): string {
  return n + ' ' + noun + (n === 1 ? '' : 's');
}

export function ScenarioInputReducer({
  plan,report,candidate,busy,canReplay,canAdd,onExecute,onStop,onAdd,
}: Props) {
  const [expanded,setExpanded] = useState(false);
  const [chosen,setChosen] = useState('');
  const [running,setRunning] = useState(false);
  const [progress,setProgress] = useState<ReductionProgress | null>(null);
  const [result,setResult] = useState<{ caseId: string; recorded: ReductionResult } | null>(null);
  const [message,setMessage] = useState('');
  const alive = useRef(true);

  useEffect(()=>{
    alive.current = true;
    return () => { alive.current = false; };
  },[]);

  const current = canReplay && sameWorkspaceContents(plan.candidate,candidate);
  const eligible = useMemo(
    () => plan.cases.filter(row=>canReduceScenario(plan,report,row.id).ok),
    [plan,report],
  );
  const selected = eligible.find(row=>row.id === chosen) ?? eligible[0];
  const shown = result?.caseId === selected?.id ? result?.recorded : null;
  const isBlocked = busy || running || !current;
  const usable = !!shown && current && isUseful(shown) && !isBlocked;

  async function reduce() {
    if (!selected || isBlocked) return;
    if (!window.confirm('Try reducing the selected buffered input? This can start up to ' +
      (MAX_REDUCTION_PAIRS * 2) + ' serial browser workers. Only the two local workspace snapshots are run. ' +
      'The original input is not changed.')) return;
    setRunning(true);
    setProgress(null);
    setResult(null);
    setMessage('Reproducing the original case before trying line deletions…');
    try {
      const output = await onExecute(plan,report,selected.id,value=>{
        if (alive.current) setProgress(value);
      });
      if (!alive.current) return;
      if (!output) {
        setMessage('The current comparison is stale or another compiler operation is active.');
      } else {
        setResult({caseId:selected.id,recorded:output});
        setMessage(explainReduction(output));
      }
    } catch {
      if (alive.current) setMessage('The input reduction did not complete safely.');
    } finally {
      if (alive.current) {
        setProgress(null);
        setRunning(false);
      }
    }
  }

  function download() {
    if (!shown || !usable) return;
    if (!window.confirm('Download the reduced buffered input as a local text file? It may contain private data.')) return;
    const saved = downloadLocalText(shown.input,'scarp-reduced-input.txt','text',MAX_PROGRAM_INPUT_BYTES);
    setMessage(saved.ok ? 'Started the local reduced input download.' : saved.error);
  }

  function addResult() {
    if (!shown || !selected || !usable || !canAdd) return;
    const added = onAdd(shown.input,selected.prompts);
    setMessage(added ? 'Added a new draft case. No compiler run was started.' : 'No capacity for a new scenario.');
  }

  return (
    <section className="scenario-card scenario-reduction" aria-label="Input reduction">
      <header className="scenario-card-heading">
        <div>
          <h3>Reduce input for a changed scenario</h3>
          <p>Find a smaller line-preserving example of the same observable difference.
            It does not modify source or automatically replace inputs.</p>
        </div>
        <button type="button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
          {expanded ? 'Hide input reducer' : 'Open input reducer'}
        </button>
      </header>
      {expanded && (
        <>
          <p>Only changed cases from the newest comparable complete report are eligible.
            The original is reproduced first. Results match the set of differing output streams or the same
            ordered diagnostic/success outcomes, not necessarily the same output text.</p>
          {!current && <p role="status">Workspace, catalog or report selection changed. Run a new comparison.</p>}
          <div className="scenario-actions">
            <label className="scenario-field">Changed case to reduce
              <select value={selected?.id ?? ''} disabled={isBlocked || eligible.length === 0}
                onChange={e=>{setChosen(e.target.value);setResult(null);setMessage('');}}>
                {!eligible.length && <option value="">No eligible case</option>}
                {eligible.map(row=><option value={row.id} key={row.id}>{row.label}</option>)}
              </select>
            </label>
            <button type="button" className="button-primary" disabled={isBlocked || !selected}
              onClick={()=>void reduce()}>Reduce selected input</button>
            <button type="button" disabled={!running} onClick={onStop}>Stop input reduction</button>
          </div>
          <p className="scenario-help">
            Up to {MAX_REDUCTION_PAIRS} comparison pairs and {Math.round(MAX_REDUCTION_DURATION_MS/1000)}
            seconds. Only whole physical lines are removed; original delimiters on retained lines stay intact.
            Results are not guaranteed to be globally minimal.
          </p>
          {progress && (
            <div className="scenario-progress" role="status">
              <progress max={progress.maxPairs} value={progress.comparedPairs} aria-label="Input-reduction comparisons" />
              {' '}{progress.phase}: comparison {progress.comparedPairs} of {progress.maxPairs};
              {' '}{countLabel(progress.inputLines,'line')}, {countLabel(progress.inputBytes,'byte')} in this trial.
            </div>
          )}
          {shown && (
            <section className="scenario-snapshot" aria-label="Reduced input result">
              <h4>{usable ? 'Smaller reproducing input' : 'Reduction result'}</h4>
              <dl className="scenario-metrics">
                <div><dt>Original bytes</dt><dd>{shown.originalBytes}</dd></div>
                <div><dt>Retained bytes</dt><dd>{shown.bytes}</dd></div>
                <div><dt>Original lines</dt><dd>{shown.originalLines}</dd></div>
                <div><dt>Retained lines</dt><dd>{shown.lines}</dd></div>
              </dl>
              <p>{witnessLabel(shown)} Checked {countLabel(shown.comparedPairs,'pair')}.
                {' '}{countLabel(shown.rejectedVariants,'candidate')} did not preserve the witness.</p>
              {usable && (
                <>
                  <details>
                    <summary>Show reduced buffered input (may be private)</summary>
                    <pre dir="ltr">{shown.input || '(empty input)'}</pre>
                  </details>
                  <div className="scenario-actions">
                    <button type="button" onClick={addResult} disabled={!canAdd}>Add as a new draft case</button>
                    <button type="button" onClick={download}>Download reduced input</button>
                  </div>
                </>
              )}
            </section>
          )}
          <p role="status" className="scenario-status">{message}</p>
        </>
      )}
    </section>
  );
}
