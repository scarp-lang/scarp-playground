import { useMemo, useState } from 'react';
import { downloadLocalText } from '../local-transfer';
import type { ComparisonChannel, ScenarioComparison } from './comparison';
import { buildStreamDiff, changesText, MAX_STREAM_CONTEXT, STREAM_PAGE_ROWS, streamDiffPage } from './stream-diff';

type Props = { comparison: ScenarioComparison };
const reviewExportLimit = 32 * 1024;

function visibleText(text: string, reveal: boolean): string {
  if (!reveal) return text.replace(/(?:\r\n|\r|\n)$/,'');
  return text.replace(/\r\n/g,' [CRLF]').replace(/\r/g,' [CR]').replace(/\n/g,' [LF]').replace(/\t/g,'⇥');
}

export function ScenarioOutputDiff({ comparison }: Props) {
  const [channel,setChannel]=useState<ComparisonChannel>(comparison.differences[0]?.channel ?? 'stdout');
  const [context,setContext]=useState(2);
  const [changesOnly,setChangesOnly]=useState(false);
  const [offset,setOffset]=useState(0);
  const [markers,setMarkers]=useState(false);
  const [message,setMessage]=useState('');
  const diff=useMemo(()=>buildStreamDiff(comparison,channel,context),[comparison,channel,context]);
  const page=diff ? streamDiffPage(diff,offset,changesOnly) : null;

  function exportExcerpt() {
    if (!diff) return;
    if (!window.confirm('Download this local excerpt comparison? It may expose part of the program output. ' +
      'Source and input are not included.')) return;
    const saved=downloadLocalText(changesText(diff),'scarp-output-excerpt-diff.txt','text',reviewExportLimit);
    setMessage(saved.ok ? 'Started the output excerpt download.' : saved.error);
  }

  return (
    <section className="scenario-output-diff" aria-label="Output excerpt differences">
      <h5>Unified output excerpt</h5>
      <div className="scenario-actions">
        <label className="scenario-field">Stream
          <select value={channel} onChange={e=>{setChannel(e.target.value as ComparisonChannel);setOffset(0);}}>
            <option value="stdout">stdout</option>
            <option value="stderr">stderr</option>
          </select>
        </label>
        <label className="scenario-field">Context lines
          <select value={context} onChange={e=>{setContext(Number(e.target.value));setOffset(0);}}>
            {Array.from({length:MAX_STREAM_CONTEXT+1},(_,i)=><option key={i} value={i}>{i}</option>)}
          </select>
        </label>
        <label className="scenario-inline-check">
          <input type="checkbox" checked={changesOnly}
            onChange={e=>{setChangesOnly(e.target.checked);setOffset(0);}} />
          Show changes only
        </label>
        <label className="scenario-inline-check">
          <input type="checkbox" checked={markers} onChange={e=>setMarkers(e.target.checked)} />
          Mark tabs and line endings
        </label>
      </div>
      {!diff || !page ? (
        <p>This exact excerpt comparison is outside the display budget. Inspect the two source-free stream previews.</p>
      ) : (
        <>
          <p>{diff.baselineBytes} baseline and {diff.candidateBytes} candidate stream bytes.</p>
          {(diff.baselineTruncated || diff.candidateTruncated || diff.rowLimitReached) &&
            <p className="scenario-snapshot">The viewer shows bounded excerpts. The comparison above checked full available streams.</p>}
          {diff.excerptEqual && diff.difference && (
            <p role="status">The excerpts agree. The full-stream difference is beyond the retained output.</p>
          )}
          {!page.total && <p>No excerpt rows match your current view.</p>}
          {page.total > 0 && (
            <div className="scenario-unified-lines" role="list" aria-label="Output lines before and after">
              {page.rows.map(row=>row.kind === 'gap' ? (
                <div className="scenario-diff-gap" key={row.id} role="listitem">
                  {row.count} unchanged line(s) omitted
                </div>
              ) : (
                <div key={row.id} role="listitem" className={'scenario-diff-line scenario-diff-' + row.kind}>
                  <span title="Baseline line">{row.baselineLine ?? '—'}</span>
                  <span title="Candidate line">{row.candidateLine ?? '—'}</span>
                  <span aria-label={row.kind === 'before' ? 'Removed' : row.kind === 'after' ? 'Added' : 'Context'}>
                    {row.kind === 'before' ? '−' : row.kind === 'after' ? '+' : ' '}
                  </span>
                  <code dir="ltr">{visibleText(row.text,markers) || ' '}</code>
                </div>
              ))}
            </div>
          )}
          <div className="scenario-actions">
            <span>{page.total ? (page.offset+1)+'–'+(page.offset+page.rows.length)+' of '+page.total+' rows' : '0 rows'}</span>
            <button type="button" disabled={!page.hasPrevious} onClick={()=>setOffset(page.offset-STREAM_PAGE_ROWS)}>
              Previous output lines
            </button>
            <button type="button" disabled={!page.hasNext} onClick={()=>setOffset(page.offset+STREAM_PAGE_ROWS)}>
              Next output lines
            </button>
            <button type="button" onClick={exportExcerpt}>Download optional output excerpt diff</button>
          </div>
        </>
      )}
      <p role="status" className="scenario-status">{message}</p>
    </section>
  );
}
