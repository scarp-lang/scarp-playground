import { reviewTextEdits, splitExactLines, type TextEdit } from '../workspace-review/line-merge';
import type { CapturedText, ComparisonChannel, FirstDifference, ScenarioComparison } from './comparison';

export const MAX_STREAM_CONTEXT = 6;
export const MAX_STREAM_ROWS = 240;
export const STREAM_PAGE_ROWS = 24;

export type StreamDiffRow = Readonly<{
  id: string;
  kind: 'context' | 'before' | 'after' | 'gap';
  baselineLine: number | null;
  candidateLine: number | null;
  text: string;
  count?: number;
}>;

export type StreamDiff = Readonly<{
  channel: ComparisonChannel;
  rows: readonly StreamDiffRow[];
  baselineBytes: number;
  candidateBytes: number;
  baselineTruncated: boolean;
  candidateTruncated: boolean;
  rowLimitReached: boolean;
  difference: FirstDifference | null;
  totalEditGroups: number;
  excerptEqual: boolean;
}>;

type StreamSlice = Readonly<{
  baseline: CapturedText;
  candidate: CapturedText;
  difference: FirstDifference | null;
}>;

function selectStream(compared: ScenarioComparison, channel: ComparisonChannel): StreamSlice {
  const baseline = channel === 'stdout' ? compared.baseline.stdout : compared.baseline.stderr;
  const candidate = channel === 'stdout' ? compared.candidate.stdout : compared.candidate.stderr;
  const difference = compared.differences.find(value=>value.channel === channel) ?? null;
  return { baseline,candidate,difference };
}

function cleanContext(value: number): number {
  return Number.isSafeInteger(value) ? Math.min(MAX_STREAM_CONTEXT,Math.max(0,value)) : 2;
}

type BuildState = {
  rows: StreamDiffRow[];
  baseline: number;
  candidate: number;
  clipped: boolean;
};

function emit(state: BuildState,row: StreamDiffRow) {
  if (state.rows.length >= MAX_STREAM_ROWS) {
    state.clipped = true;
    return;
  }
  state.rows.push(row);
}

function contextLine(state: BuildState, source: readonly string[]) {
  emit(state,{
    id:'same-'+state.baseline+'-'+state.candidate,
    kind:'context',
    baselineLine:state.baseline+1,
    candidateLine:state.candidate+1,
    text:source[state.baseline],
  });
  state.baseline++;
  state.candidate++;
}

function omitContext(state: BuildState, count: number) {
  if (!count) return;
  emit(state,{
    id:'omit-'+state.baseline+'-'+state.candidate,
    kind:'gap',
    baselineLine:null,
    candidateLine:null,
    text:'',
    count,
  });
  state.baseline += count;
  state.candidate += count;
}

/**
 * Context on each side of an edit region is shown once. Text outside context
 * windows is represented with a count, not an artificial source line.
 */
function emitContext(
  state: BuildState,
  lines: readonly string[],
  end: number,
  leading: number,
  trailing: number,
) {
  const span = Math.max(0,end-state.baseline);
  const front = Math.min(span,leading);
  const back = Math.min(span-front,trailing);
  for (let i=0;i<front;i++) contextLine(state,lines);
  omitContext(state,span-front-back);
  for (let i=0;i<back;i++) contextLine(state,lines);
}

function emitEdit(state: BuildState, edit: TextEdit, lines: readonly string[]) {
  while (state.baseline < edit.end) {
    emit(state,{
      id:'old-'+state.baseline,
      kind:'before',
      baselineLine:state.baseline+1,
      candidateLine:null,
      text:lines[state.baseline],
    });
    state.baseline++;
  }
  for (const content of edit.replacement) {
    emit(state,{
      id:'new-'+state.candidate,
      kind:'after',
      baselineLine:null,
      candidateLine:state.candidate+1,
      text:content,
    });
    state.candidate++;
  }
}

export function buildStreamDiff(
  compared: ScenarioComparison, channel: ComparisonChannel, requestedContext = 2,
): StreamDiff | null {
  const { baseline,candidate,difference } = selectStream(compared,channel);
  const edits = reviewTextEdits(baseline.excerpt,candidate.excerpt);
  const baselineLines = splitExactLines(baseline.excerpt,1024);
  if (!edits.ok || !baselineLines) return null;
  const context = cleanContext(requestedContext);
  const state: BuildState = {rows:[],baseline:0,candidate:0,clipped:false};
  for (const [index,edit] of edits.edits.entries()) {
    if (state.clipped) break;
    emitContext(state,baselineLines,edit.start,index ? context : 0,context);
    emitEdit(state,edit,baselineLines);
  }
  if (!state.clipped) {
    const hasEdits = edits.edits.length > 0;
    emitContext(state,baselineLines,baselineLines.length,context,hasEdits ? 0 : context);
  }
  return {
    channel,
    rows:state.rows,
    baselineBytes:baseline.bytes,
    candidateBytes:candidate.bytes,
    baselineTruncated:baseline.clipped,
    candidateTruncated:candidate.clipped,
    rowLimitReached:state.clipped,
    difference,
    totalEditGroups:edits.edits.length,
    excerptEqual:baseline.excerpt === candidate.excerpt,
  };
}

export type StreamDiffPage = Readonly<{
  offset: number;
  total: number;
  hasNext: boolean;
  hasPrevious: boolean;
  rows: readonly StreamDiffRow[];
}>;

export function streamDiffPage(
  diff: StreamDiff, offset: number, changesOnly: boolean,
): StreamDiffPage {
  const list = changesOnly
    ? diff.rows.filter(row=>row.kind==='before' || row.kind==='after')
    : diff.rows;
  const lastPage = Math.max(0,Math.floor((list.length-1)/STREAM_PAGE_ROWS)*STREAM_PAGE_ROWS);
  const start = Number.isSafeInteger(offset)
    ? Math.max(0,Math.min(Math.floor(offset/STREAM_PAGE_ROWS)*STREAM_PAGE_ROWS,lastPage))
    : 0;
  return {
    offset:start,
    total:list.length,
    hasNext:start+STREAM_PAGE_ROWS<list.length,
    hasPrevious:start>0,
    rows:list.slice(start,start+STREAM_PAGE_ROWS),
  };
}

export function changesText(diff: StreamDiff): string {
  const head = [
    'Scarp Playground ' + diff.channel + ' excerpt comparison',
    'Baseline bytes: ' + diff.baselineBytes + '; candidate bytes: ' + diff.candidateBytes,
    'Retained excerpts only. Line endings below belong to the displayed excerpts.',
  ];
  if (diff.baselineTruncated || diff.candidateTruncated || diff.rowLimitReached) {
    head.push('The originals exceed the display limit; the following edits are not complete.');
  }
  if (diff.difference) {
    head.push('First full-stream difference: scalar column ' + diff.difference.column +
      ', line ' + diff.difference.line);
  }
  return head.join('\n') + '\n\n' + diff.rows.map(row => {
    if (row.kind === 'gap') return '[omitted ' + row.count + ' unchanged lines]\n';
    const prefix = row.kind === 'before' ? '- ' : row.kind === 'after' ? '+ ' : '  ';
    const ending = /(?:\r\n|\r|\n)$/.test(row.text) ? '' : '\n[no line ending]\n';
    return prefix + row.text + ending;
  }).join('');
}
