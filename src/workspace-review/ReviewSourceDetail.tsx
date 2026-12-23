import { useMemo, useState } from 'react';
import type { FileReview, FileReviewReason } from './plan';
import {
  inspectVisibleSource, MAX_VISIBLE_REVIEW_LINES, summarizeReviewEdits, type ReviewSide,
} from './inspection';

const reasonFor: Record<FileReviewReason, string> = {
  'exact-base': 'The current file matches the recorded base exactly.',
  'matches-incoming': 'The proposed content is already present, including its line endings.',
  'both-added': 'The current and proposed workspaces added different source at this path.',
  'deleted-locally': 'This file was removed locally after the review base was captured.',
  'modified-before-removal': 'The review removes a file that has local edits.',
  'independent-edits': 'The proposed and local changes touch independent line regions.',
  'overlapping-edits': 'The changes overlap or compete at the same insertion boundary.',
  'comparison-unavailable': 'This file is outside the bounded line comparison or merged source limit.',
};

const sideLabels: Record<ReviewSide, string> = {
  current: 'Local source',
  before: 'Recorded base',
  after: 'Incoming source',
  merged: 'Combined source',
};

const labelFor = (side: ReviewSide) => sideLabels[side];

type Props = {
  file: FileReview;
  onNavigate: (path: string, line: number) => void;
};

function lineRange(start: number, count: number): string {
  if (count <= 0) return 'position ' + start;
  return count === 1 ? 'line ' + start : 'lines ' + start + '–' + (start + count - 1);
}

export function ReviewSourceDetail({ file, onNavigate }: Props) {
  const [side, setSide] = useState<ReviewSide>('current');
  const [offset, setOffset] = useState(0);
  const [changes, setChanges] = useState(false);
  const selectedSide = side === 'merged' && file.textMerge?.kind !== 'merged' ? 'current' : side;
  const source = useMemo(() => inspectVisibleSource(file, selectedSide, offset), [file, selectedSide, offset]);
  const summary = useMemo(() => changes ? summarizeReviewEdits(file) : null, [changes, file]);
  const sourceSides: ReviewSide[] = ['current', 'before', 'after'];
  if (file.textMerge?.kind === 'merged') sourceSides.push('merged');
  const requestedKey = (value: ReviewSide) => {
    setSide(value);
    setOffset(0);
  };

  return (
    <section className="review-detail" aria-label="Selected source comparison">
      <header className="review-detail-header">
        <div>
          <h3>{file.path}</h3>
          <p>{reasonFor[file.reason]}</p>
        </div>
        {file.current !== null && (
          <button type="button" onClick={() => onNavigate(file.path, 1)}>Open local file</button>
        )}
      </header>
      {file.textMerge?.kind === 'conflict' && (
        <details className="review-conflict-details">
          <summary>
            {file.textMerge.conflicts.length + file.textMerge.hiddenConflicts} contested line region(s)
          </summary>
          <ul>
            {file.textMerge.conflicts.map((part, index) => (
              <li key={index}>
                Recorded base {lineRange(part.start + 1, part.end - part.start)}:
                {' '}local replacement {part.local.replacement.length} lines;
                {' '}incoming replacement {part.incoming.replacement.length} lines.
              </li>
            ))}
          </ul>
          {file.textMerge.hiddenConflicts > 0 && (
            <p>Further conflict ranges are deliberately hidden. Both sources are still available below.</p>
          )}
        </details>
      )}
      <div className="review-badge-row" role="group" aria-label="Choose a source version">
        {sourceSides.map(value => (
          <button type="button" key={value} aria-pressed={value === selectedSide}
            onClick={() => requestedKey(value)}>
            {labelFor(value)}
          </button>
        ))}
      </div>
      {source.state === 'absent' && <p>This file does not exist on the selected side.</p>}
      {source.state === 'unavailable' && <p>The selected source exceeds the bounded line viewer.</p>}
      {source.state === 'visible' && (
        <>
          <div className="review-pagination">
            <span>{source.totalLines === 0 ? 'Empty file'
              : 'Lines ' + (source.offset + 1) + '–' + (source.offset + source.lines.length) +
                ' of ' + source.totalLines}</span>
            <button type="button" disabled={source.offset <= 0}
              onClick={() => setOffset(Math.max(0, source.offset - MAX_VISIBLE_REVIEW_LINES))}>
              Previous lines
            </button>
            <button type="button" disabled={source.offset + source.lines.length >= source.totalLines}
              onClick={() => setOffset(source.offset + MAX_VISIBLE_REVIEW_LINES)}>
              Next lines
            </button>
          </div>
          <div className="review-source-lines" role="list" aria-label={sideLabels[selectedSide]}>
            {source.lines.map(line => (
              <div className="review-source-line" role="listitem" key={line.number}>
                {selectedSide === 'current' ? (
                  <button type="button" className="review-source-number"
                    aria-label={'Open local line ' + line.number}
                    onClick={() => onNavigate(file.path, line.number)}>
                    {line.number}
                  </button>
                ) : <span className="review-source-number">{line.number}</span>}
                <code dir="ltr">{line.visible || ' '}{line.clipped && '[clipped]'}</code>
                <span className="review-eol">{line.eol === 'none' ? 'EOF' : line.eol}</span>
              </div>
            ))}
          </div>
          <p className="review-help">
            Tabs and hidden direction-control characters are labeled here. The review never
            replaces them or changes original line endings.
          </p>
        </>
      )}
      <div className="review-diff-summary">
        <button type="button" aria-expanded={changes} onClick={() => setChanges(!changes)}>
          {changes ? 'Hide changed regions' : 'Show changed regions'}
        </button>
        {summary && !summary.available && (
          <p>Exact changed regions exceeded the comparison budget. Inspect the bounded source sides instead.</p>
        )}
        {summary?.available && (
          <div>
            <p>{summary.total} local-to-incoming changed region(s).</p>
            {summary.total > summary.edits.length && <p>Only the first 16 regions are displayed.</p>}
            <ul>
              {summary.edits.map((part, index) => (
                <li key={index}>
                  Local {lineRange(part.beforeStart, part.beforeCount)}
                  {' → '}incoming {lineRange(part.afterStart, part.afterCount)}
                  {part.examples.length > 0 && (
                    <pre>{part.examples.map(line => line.visible + (line.clipped ? ' [clipped]' : '')).join('\n')}</pre>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
