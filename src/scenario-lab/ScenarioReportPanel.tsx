import { useMemo, useState } from 'react';
import { downloadLocalText } from '../local-transfer';
import { comparisonPolicyLabels } from './catalog';
import type { CapturedText, RunObservation } from './comparison';
import { ScenarioOutputDiff } from './ScenarioOutputDiff';
import type { ScenarioRunReport, ScenarioRunRow } from './runner';
import {
  exportScenarioReport, filterScenarioReport, MAX_SCENARIO_REPORT_BYTES, MAX_SCENARIO_SEARCH_BYTES,
  scenarioFinishMessage, scenarioHistoryBudget, scenarioReportCounts, type ScenarioHistory, type ScenarioReportFilter,
} from './report';

type Props = {
  history: ScenarioHistory;
  selectedId: number | null;
  busy: boolean;
  replayAllowed: boolean;
  replayReason: string;
  onSelect: (id: number) => void;
  onForget: (id: number) => void;
  onForgetAll: () => void;
  onReplay: () => void;
};

type Channel = 'summary' | 'stdout' | 'stderr' | 'diagnostic' | 'diff';

function textWithMarkers(text: string): string {
  let result = '';
  for (const char of text) {
    const point = char.codePointAt(0)!;
    if (char === '\n') result += '↵\n';
    else if (char === '\r') result += '␍';
    else if (char === '\t') result += '⇥';
    else if (point < 0x20 || (point >= 0x7f && point <= 0x9f) ||
      (point >= 0x200b && point <= 0x200f) || (point >= 0x202a && point <= 0x202e) ||
      (point >= 0x2060 && point <= 0x2069)) {
      result += '[U+' + point.toString(16).toUpperCase().padStart(4,'0') + ']';
    } else result += char;
  }
  return result;
}

function CapturedStream({ text, markers }: { text: CapturedText; markers: boolean }) {
  return (
    <div className="scenario-stream">
      <p>{text.bytes} UTF-8 bytes in the original stream.</p>
      <pre dir="ltr">{text.excerpt ? (markers ? textWithMarkers(text.excerpt) : text.excerpt) : '(empty)'}</pre>
      {text.clipped && <p>Display clipped. The comparison used the complete available stream.</p>}
    </div>
  );
}

function Observation({ title, observation, channel, markers }:
  { title: string; observation: RunObservation; channel: Exclude<Channel, 'diff'>; markers: boolean }) {
  return (
    <section className="scenario-observation" aria-label={title}>
      <h5>{title}</h5>
      <p>
        {observation.kind === 'success' ? 'Success' : observation.kind === 'diagnostic'
          ? 'Compiler diagnostic ' + observation.code : 'No comparable result'}
      </p>
      {channel === 'stdout' && <CapturedStream text={observation.stdout} markers={markers} />}
      {channel === 'stderr' && <CapturedStream text={observation.stderr} markers={markers} />}
      {channel === 'diagnostic' &&
        <pre dir="ltr">{markers ? textWithMarkers(observation.detail) : observation.detail}</pre>}
      {channel === 'summary' && (
        <ul>
          <li>{observation.stdout.bytes} stdout bytes</li>
          <li>{observation.stderr.bytes} stderr bytes</li>
          <li>{observation.turnaroundMs === null ? 'Timing unavailable'
            : observation.turnaroundMs + ' ms browser turnaround'}</li>
        </ul>
      )}
    </section>
  );
}

function RowResult({ row }: { row: ScenarioRunRow }) {
  const [channel,setChannel] = useState<Channel>('summary');
  const [markers,setMarkers] = useState(false);
  const all: Channel[] = ['summary','stdout','stderr','diagnostic','diff'];
  const comparison = row.comparison;
  return (
    <section className="scenario-row-result" aria-label={'Details for ' + row.label}>
      <h4>{row.label}</h4>
      <p>{comparison.explanation}</p>
      {comparison.differences.length > 0 && (
        <ul className="scenario-differences">
          {comparison.differences.map(item=>(
            <li key={item.channel}>{item.channel} first difference at scalar column {item.column},
              {' '}line {item.line}: <code>{item.baselineToken}</code> → <code>{item.candidateToken}</code></li>
          ))}
        </ul>
      )}
      <div className="scenario-actions" role="group" aria-label="Inspect result details">
        {all.map(value=>(
          <button type="button" key={value} aria-pressed={value === channel}
            onClick={()=>setChannel(value)}>{value}</button>
        ))}
        {channel !== 'summary' && channel !== 'diff' && (
          <label className="scenario-inline-check">
            <input type="checkbox" checked={markers} onChange={e=>setMarkers(e.target.checked)} />
            Show whitespace and control marks
          </label>
        )}
      </div>
      {channel === 'diff' ? <ScenarioOutputDiff comparison={comparison} /> : (
        <div className="scenario-observation-grid">
          <Observation title="Baseline" observation={comparison.baseline} channel={channel} markers={markers} />
          <Observation title="Candidate" observation={comparison.candidate} channel={channel} markers={markers} />
        </div>
      )}
    </section>
  );
}

function Banner({ report }: { report: ScenarioRunReport }) {
  const count = scenarioReportCounts(report);
  return (
    <div className="scenario-report-banner">
      <p>{scenarioFinishMessage(report)}</p>
      <dl className="scenario-metrics">
        <div><dt>Unchanged</dt><dd>{count.unchanged}</dd></div>
        <div><dt>Changed</dt><dd>{count.changed}</dd></div>
        <div><dt>Inconclusive</dt><dd>{count.inconclusive}</dd></div>
        <div><dt>Not paired</dt><dd>{count.unpaired}</dd></div>
      </dl>
      <p className="scenario-help">
        Policy: {comparisonPolicyLabels[report.policy]}. {report.finishedRuns}/{report.totalRuns} worker runs
        completed in {report.elapsedMs} ms browser time, not a compiler benchmark.
      </p>
    </div>
  );
}

export function ScenarioReportPanel({
  history,selectedId,busy,replayAllowed,replayReason,onSelect,onForget,onForgetAll,onReplay,
}: Props) {
  const [scope,setScope] = useState<ScenarioReportFilter['scope']>('all');
  const [search,setSearch] = useState('');
  const [rowId,setRowId] = useState('');
  const [includeLabels,setIncludeLabels] = useState(false);
  const [includeExcerpts,setIncludeExcerpts] = useState(false);
  const [message,setMessage] = useState('');
  const active = history.entries.find(item=>item.id === selectedId) ?? history.entries[0];
  const selected = active?.report;
  const retention = scenarioHistoryBudget(history);
  const view = useMemo(() => selected ? filterScenarioReport(selected,{scope,search}) : null,[selected,scope,search]);
  const detail = view?.rows.find(row=>row.id === rowId) ?? view?.rows[0];

  function exportReport() {
    if (!selected) return;
    if ((includeExcerpts || includeLabels) && !window.confirm(
      'Include the selected case labels or output excerpts in this local download? They may contain private data. ' +
      'Exact source files and buffered input are never included.',
    )) return;
    const file = exportScenarioReport(selected,{includeLabels,includeExcerpts});
    if (!file) {
      setMessage('The result exceeds the local report export limit.');
      return;
    }
    const result = downloadLocalText(file,'scarp-scenario-report.json','json',MAX_SCENARIO_REPORT_BYTES);
    setMessage(result.ok ? 'Started a local report download.' : result.error);
  }

  if (!active || !selected || !view) return (
    <section className="scenario-card" aria-label="Comparison results">
      <h3>Comparison results</h3>
      <p>Run a baseline/candidate comparison to see paired outcomes here. Nothing is saved on reload.</p>
    </section>
  );

  return (
    <section className="scenario-card" aria-label="Comparison results">
      <header className="scenario-card-heading">
        <div><h3>Comparison results</h3><p>Session-only reports, newest first. No exact source or input is kept here.</p></div>
        <label className="scenario-field">Report
          <select value={active.id} onChange={e=>{onSelect(Number(e.target.value));setRowId('');}}>
            {history.entries.map(item=>(
              <option key={item.id} value={item.id}>Run {item.id}: {item.report.title}</option>
            ))}
          </select>
        </label>
      </header>
      <p className="scenario-help">{retention.entries} retained report(s), {retention.textBytes} / {retention.limit}
        {' '}UTF-8 bytes of retained evidence. Older results expire as the budget fills.</p>
      <Banner report={selected} />
      <div className="scenario-actions">
        <label className="scenario-field">Search case label
          <input value={search} maxLength={MAX_SCENARIO_SEARCH_BYTES} onChange={e=>setSearch(e.target.value)} />
        </label>
        <label className="scenario-field">Show
          <select value={scope} onChange={e=>setScope(e.target.value as ScenarioReportFilter['scope'])}>
            <option value="all">Every result</option>
            <option value="unchanged">Unchanged</option>
            <option value="changed">Changed</option>
            <option value="inconclusive">Inconclusive</option>
            <option value="unpaired">Not paired</option>
          </select>
        </label>
        <button type="button" disabled={busy || !replayAllowed} title={replayReason} onClick={onReplay}>
          Replay changed, inconclusive or unpaired
        </button>
        <button type="button" disabled={busy} onClick={()=>onForget(active.id)}>Forget this report</button>
        <button type="button" disabled={busy} onClick={()=>{
          if (window.confirm('Forget all comparison results in this tab? Source and input drafts stay unchanged.')) onForgetAll();
        }}>Forget all reports</button>
      </div>
      {!replayAllowed && replayReason && <p className="scenario-help">{replayReason}</p>}
      <div className="scenario-results-grid">
        <ul className="scenario-results" aria-label="Scenario outcome entries">
          {view.rows.map(row=>(
            <li key={row.id}>
              <button type="button" aria-pressed={detail?.id === row.id} onClick={()=>setRowId(row.id)}>
                <span>{row.label}</span>
                <span className={'scenario-badge scenario-' + row.comparison.status}>{row.comparison.status}</span>
              </button>
            </li>
          ))}
          {view.unpaired.map(row=>(
            <li key={row.id} className="scenario-not-paired">{row.label} · no completed pair</li>
          ))}
          {view.rows.length === 0 && view.unpaired.length === 0 && <li>No results match your filter.</li>}
        </ul>
        {detail && <RowResult row={detail} key={active.id + ':' + detail.id} />}
      </div>
      <fieldset className="scenario-report-export">
        <legend>Download an evidence report</legend>
        <p>By default the JSON contains classifications, byte counts and positions only.
          It never includes source code or exact scenario input. Review it before sharing.</p>
        <label className="scenario-inline-check">
          <input type="checkbox" checked={includeLabels} onChange={e=>setIncludeLabels(e.target.checked)} />
          Include case labels
        </label>
        <label className="scenario-inline-check">
          <input type="checkbox" checked={includeExcerpts} onChange={e=>setIncludeExcerpts(e.target.checked)} />
          Include bounded output and diagnostic excerpts
        </label>
        <button type="button" onClick={exportReport}>Download JSON report</button>
      </fieldset>
      <p role="status" className="scenario-status">{message}</p>
    </section>
  );
}
