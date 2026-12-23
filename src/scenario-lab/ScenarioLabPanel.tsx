import { useEffect, useMemo, useRef, useState } from 'react';
import { downloadLocalText, readBoundedUtf8File } from '../local-transfer';
import { MAX_PORTABLE_WORKSPACE_BYTES, parsePortableWorkspace } from '../portable-workspace';
import { sameWorkspaceContents } from '../session-safety';
import { captureSourceCheckpoint, type SourceCheckpoint } from '../source-checkpoint';
import type { TestCase } from '../runner/test-cases';
import type { Workspace } from '../workspace';
import {
  MAX_SCENARIO_FILE_BYTES,
  addScenarioCase, newScenarioCatalog, parseScenarioCatalog, serializeScenarioCatalog, validateScenarioCatalog,
  type ScenarioCatalog,
} from './catalog';
import {
  createScenarioRunPlan, scenarioPlanDetails, SCENARIO_DEADLINE_MS,
  type ScenarioProgress, type ScenarioRunPlan, type ScenarioRunReport,
} from './runner';
import {
  forgetScenarioReport, newScenarioHistory, recordScenarioReport, scenarioReplaySelection,
  type ScenarioHistory,
} from './report';
import { ScenarioDraftEditor } from './ScenarioDraftEditor';
import { ScenarioInputReducer, type ExecuteInputReduction } from './ScenarioInputReducer';
import { ScenarioReportPanel } from './ScenarioReportPanel';
import './scenario-lab.css';

type Props = {
  workspace: Workspace;
  activeFile: string;
  checkpoint: SourceCheckpoint | null;
  compilerBusy: boolean;
  input: string;
  allowPrompts: boolean;
  existingCases: readonly TestCase[];
  onExecute: (
    plan: ScenarioRunPlan, progress: (state: ScenarioProgress) => void,
  ) => Promise<ScenarioRunReport | null>;
  onReduce: ExecuteInputReduction;
  onStop: () => void;
  onClose: () => void;
};

type Baseline = {
  origin: 'editor' | 'checkpoint' | 'file';
  snapshot: SourceCheckpoint;
};

type PreviousRun = {
  plan: ScenarioRunPlan;
  report: ScenarioRunReport;
  historyId: number;
};

const baselineLabels: Record<Baseline['origin'], string> = {
  editor: 'Captured current workspace',
  checkpoint: 'Copied from source checkpoint',
  file: 'Imported portable workspace',
};

function names(catalog: ScenarioCatalog): string[] {
  return catalog.cases.map(row=>row.id);
}

export function ScenarioLabPanel({
  workspace,activeFile,checkpoint,compilerBusy,input,allowPrompts,existingCases,
  onExecute,onReduce,onStop,onClose,
}: Props) {
  const [baseline,setBaseline] = useState<Baseline | null>(null);
  const [catalog,setCatalog] = useState<ScenarioCatalog>(()=>newScenarioCatalog());
  const [selected,setSelected] = useState<string[]>(['case-1']);
  const [imported,setImported] = useState<ScenarioCatalog | null>(null);
  const [history,setHistory] = useState<ScenarioHistory>(()=>newScenarioHistory());
  const [selectedReport,setSelectedReport] = useState<number | null>(null);
  const [previous,setPrevious] = useState<PreviousRun | null>(null);
  const [progress,setProgress] = useState<ScenarioProgress | null>(null);
  const [running,setRunning] = useState(false);
  const [reading,setReading] = useState(false);
  const [message,setMessage] = useState('');
  const readHandle = useRef<AbortController | null>(null);
  const alive = useRef(true);

  useEffect(()=>{
    alive.current = true;
    return () => {
      alive.current = false;
      readHandle.current?.abort();
    };
  },[]);

  const verified = useMemo(()=>validateScenarioCatalog(catalog),[catalog]);
  const ready = useMemo(()=>baseline
    ? createScenarioRunPlan(baseline.snapshot.workspace,workspace,catalog,selected)
    : null,[baseline,workspace,catalog,selected]);
  const preview = ready?.ok ? scenarioPlanDetails(ready.value) : null;
  const blocked = compilerBusy || running || reading;

  const replay = useMemo(()=>{
    if (!previous || !baseline || selectedReport !== previous.historyId) {
      return { ok: false, error: 'Select the latest comparison to replay its nonmatching inputs.' } as const;
    }
    return scenarioReplaySelection(previous.plan, previous.report, baseline.snapshot.workspace, workspace, catalog);
  },[previous,baseline,workspace,catalog,selectedReport]);

  function changeBaseline(next: SourceCheckpoint, origin: Baseline['origin']) {
    setBaseline({ origin, snapshot: next });
    setMessage(baselineLabels[origin] + ' as the detached baseline. The editor was not replaced.');
  }

  function takeBaseline() {
    if (blocked) return;
    const captured = captureSourceCheckpoint(workspace,activeFile);
    if (!captured) {
      setMessage('Select a valid source workspace to capture the baseline.');
      return;
    }
    changeBaseline(captured,'editor');
  }

  async function chooseFile(file: File | undefined, kind: 'baseline' | 'catalog') {
    if (!file || running || compilerBusy) return;
    readHandle.current?.abort();
    const controller = new AbortController();
    readHandle.current = controller;
    setReading(true);
    setMessage('Reading the chosen file from this browser only…');
    const loaded = await readBoundedUtf8File(file,kind === 'baseline'
      ? MAX_PORTABLE_WORKSPACE_BYTES : MAX_SCENARIO_FILE_BYTES,controller.signal);
    if (!alive.current || controller.signal.aborted || readHandle.current !== controller) return;
    readHandle.current = null;
    setReading(false);
    if (!loaded.ok) {
      setMessage(loaded.error);
      return;
    }
    if (kind === 'baseline') {
      const importedWorkspace = parsePortableWorkspace(loaded.value);
      if (!importedWorkspace) {
        setMessage('Choose a valid source-only Playground workspace export for the baseline.');
        return;
      }
      const snap = captureSourceCheckpoint(importedWorkspace.workspace,importedWorkspace.activeFile);
      if (snap) changeBaseline(snap,'file');
      else setMessage('The exported project is invalid.');
      return;
    }
    const next = parseScenarioCatalog(loaded.value);
    if (!next.ok) {
      setMessage(next.error);
      return;
    }
    setImported(next.value);
    setMessage('Catalog read. Review the metadata and confirm before replacing your draft.');
  }

  function installCatalog(next: ScenarioCatalog) {
    setCatalog(next);
    setSelected(names(next));
    setImported(null);
    setMessage('Replaced the comparison draft. No scenarios were executed.');
  }

  function useExistingCases() {
    if (blocked || existingCases.length === 0) return;
    const result = validateScenarioCatalog({
      ...catalog,
      cases: existingCases.map((row,i)=>({
        id: 'case-' + (i + 1),
        label: row.name,
        stdin: row.stdin,
        prompts: row.allowPrompts,
      })),
    });
    if (!result.ok) {
      setMessage('Correct or reduce the existing cases before copying their inputs: ' + result.error);
      return;
    }
    setImported(result.value);
    setMessage('Copied inputs and case labels for preview. Existing expected outputs were not copied.');
  }

  function exportCatalog() {
    const serialized = serializeScenarioCatalog(catalog);
    if (!serialized.ok) {
      setMessage(serialized.error);
      return;
    }
    if (!window.confirm('Download these scenario definitions, including exact buffered input and notes? ' +
      'Review before sharing. This does not include either workspace or past output.')) return;
    const x = downloadLocalText(
      serialized.value,'scarp-scenario-catalog.json','json',MAX_SCENARIO_FILE_BYTES,
    );
    setMessage(x.ok ? 'Started a local download of the scenario catalog.' : x.error);
  }

  async function compare(ids: readonly string[]) {
    if (!baseline || blocked) return;
    const result = createScenarioRunPlan(baseline.snapshot.workspace,workspace,catalog,ids);
    if (!result.ok) {
      setMessage(result.error);
      return;
    }
    const selectedPlan = result.value;
    if (selectedPlan.cases.some(row=>row.prompts) &&
        !window.confirm('Run both source snapshots with the selected buffered prompt inputs? ' +
          'The same input goes to both disposable browser workers. There is no terminal access.')) return;
    setRunning(true);
    setProgress(null);
    setMessage('Preparing a serial comparison of exact source snapshots.');
    try {
      const report = await onExecute(selectedPlan, value => {
        if (alive.current) setProgress(value);
      });
      if (!alive.current) return;
      if (!report) {
        setMessage('The run could not start because the editor changed or the compiler lane was busy.');
      } else {
        const saved = recordScenarioReport(history,report);
        if (saved === history) {
          setMessage('Comparison completed, but its retained evidence exceeds the local history budget.');
          return;
        }
        const id = saved.entries[0].id;
        setHistory(saved);
        setSelectedReport(id);
        setPrevious({ plan: selectedPlan, report, historyId: id });
        setMessage(report.state === 'complete'
          ? 'Stored the comparison in temporary session history.'
          : 'Stored only the completed pairs. Interrupted scenarios are marked unpaired.');
      }
    } catch {
      if (alive.current) setMessage('The browser comparison could not complete safely.');
    } finally {
      if (alive.current) {
        setRunning(false);
        setProgress(null);
      }
    }
  }

  function forget(id: number) {
    setHistory(current=>forgetScenarioReport(current,id));
    if (selectedReport === id) setSelectedReport(null);
    if (previous?.historyId === id) setPrevious(null);
  }

  return (
    <section id="scenario-lab-panel" className="project-search scenario-lab"
      aria-label="Compare two Scarp workspace revisions">
      <header className="project-search-bar">
        <div>
          <h2>Scenario Lab</h2>
          <p>Compare exact browser behavior for the same inputs across two local source snapshots.</p>
        </div>
        <button type="button" onClick={()=>{ onStop(); onClose(); }}>Close Scenario Lab</button>
      </header>
      <div className="scenario-overview">
        <section className="scenario-card" aria-label="Baseline source">
          <h3>1. Choose a baseline</h3>
          <p>Save a local baseline first, then edit the candidate in the normal editor. This tool never replaces source.</p>
          <div className="scenario-actions">
            <button type="button" disabled={blocked} onClick={takeBaseline}>Capture current source</button>
            <button type="button" disabled={blocked || !checkpoint}
              onClick={()=>{if(checkpoint)changeBaseline(checkpoint,'checkpoint');}}>
              Use source checkpoint
            </button>
            <label className="scenario-field">Open portable source workspace
              <input type="file" accept=".json,application/json" disabled={blocked}
                onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';void chooseFile(file,'baseline');}} />
            </label>
          </div>
          {baseline && (
            <div className="scenario-snapshot">
              <strong>{baselineLabels[baseline.origin]}</strong>
              <p>Entrypoint: <code>{baseline.snapshot.workspace.entry}</code>.{' '}
                {Object.keys(baseline.snapshot.workspace.files).length} source file(s).</p>
              {sameWorkspaceContents(baseline.snapshot.workspace,workspace) &&
                <p>The editor still matches the baseline. Identical sources are useful for repeatability, not change coverage.</p>}
              <button type="button" disabled={blocked} onClick={()=>{
                setBaseline(null);setPrevious(null);setMessage('Discarded the comparison baseline.');
              }}>Discard baseline</button>
            </div>
          )}
          <p>Candidate: current editor, entrypoint <code>{workspace.entry}</code>.</p>
        </section>
        <section className="scenario-card" aria-label="Scenario catalog transport">
          <h3>2. Prepare a scenario catalog</h3>
          <p>Catalog JSON carries labels, notes, and buffered inputs. It never carries source code or execution results.</p>
          <div className="scenario-actions">
            <label className="scenario-field">Open local scenario JSON
              <input type="file" accept=".json,application/json" disabled={blocked}
                onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';void chooseFile(file,'catalog');}} />
            </label>
            <button type="button" disabled={blocked || existingCases.length === 0} onClick={useExistingCases}>
              Copy inputs from test cases
            </button>
            <button type="button" disabled={blocked || !verified.ok} onClick={exportCatalog}>Download catalog JSON</button>
          </div>
          {imported && (
            <section className="scenario-snapshot" aria-label="Catalog import preview">
              <h4>{imported.title}</h4>
              <p>{imported.cases.length} input case(s); no execution or source replacement.</p>
              <ul>{imported.cases.map(row=><li key={row.id}>{row.label}{row.prompts ? ' (prompts enabled)' : ''}</li>)}</ul>
              <div className="scenario-actions">
                <button type="button" disabled={blocked} onClick={()=>installCatalog(imported)}>Replace draft with these cases</button>
                <button type="button" onClick={()=>setImported(null)}>Discard import preview</button>
              </div>
            </section>
          )}
        </section>
      </div>

      <ScenarioDraftEditor catalog={catalog} selected={selected} busy={blocked}
        currentInput={input} currentPrompts={allowPrompts} onCatalog={setCatalog} onSelection={setSelected} />

      <section className="scenario-card scenario-execute" aria-label="Execute baseline and candidate comparison">
        <h3>3. Run the selected comparison</h3>
        <p>Baseline and candidate run separately, in order, with identical input for each case.
          No parallel workers. The whole comparison stops after at most {Math.round(SCENARIO_DEADLINE_MS/1000)} seconds.</p>
        {preview && (
          <p>{preview.runs} maximum worker runs across {preview.rows} cases;
            {' '}{preview.inputBytes} input bytes per side. {preview.baselineFiles} baseline files;
            {' '}{preview.candidateFiles} candidate files.</p>
        )}
        {ready && !ready.ok && <p className="scenario-help">{ready.error}</p>}
        <div className="scenario-actions">
          <button type="button" className="button-primary" disabled={blocked || !ready?.ok}
            onClick={()=>void compare(selected)}>Compare selected cases</button>
          <button type="button" disabled={!running} onClick={onStop}>Stop comparison</button>
        </div>
        {progress && (
          <div className="scenario-progress" role="status">
            <progress max={progress.totalRuns} value={progress.finishedRuns}
              aria-label="Completed comparison worker runs" />
            {' '}{progress.finishedRuns}/{progress.totalRuns} complete;
            {' '}{progress.side} run for {progress.label}.
          </div>
        )}
        <p className="scenario-status" role="status">{message}</p>
      </section>
      <ScenarioReportPanel history={history} selectedId={selectedReport} busy={blocked}
        replayAllowed={replay.ok && replay.cases.length > 0}
        replayReason={replay.ok ? (replay.cases.length ? '' : 'No changed or missing pairs to replay.') : replay.error}
        onSelect={setSelectedReport} onForget={forget} onForgetAll={()=>{
          setHistory(newScenarioHistory());
          setSelectedReport(null);
          setPrevious(null);
          setMessage('Forgot all temporary comparison records.');
        }}
        onReplay={()=>{if(replay.ok && replay.cases.length) void compare(replay.cases);}} />
      {previous && selectedReport === previous.historyId && (
        <ScenarioInputReducer key={previous.historyId} plan={previous.plan} report={previous.report}
          candidate={workspace} busy={blocked} canReplay={replay.ok} canAdd={catalog.cases.length < 8}
          onExecute={onReduce} onStop={onStop} onAdd={(stdin,prompts)=>{
            if (blocked) return false;
            const changed = addScenarioCase(catalog,{stdin,prompts});
            if (!changed.ok) return false;
            setCatalog(changed.value);
            setSelected([...selected,changed.value.cases.at(-1)!.id]);
            return true;
          }} />
      )}
    </section>
  );
}
