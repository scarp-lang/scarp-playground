import { useEffect, useRef, useState } from 'react';
import { downloadLocalText, readBoundedUtf8File } from '../local-transfer';
import {
  MAX_PORTABLE_WORKSPACE_BYTES, parsePortableWorkspace,
} from '../portable-workspace';
import { captureSourceCheckpoint } from '../source-checkpoint';
import type { SourceCheckpoint } from '../source-checkpoint';
import { sameWorkspaceContents } from '../session-safety';
import type { Workspace } from '../workspace';
import {
  createReviewBundle, MAX_REVIEW_BYTES, MAX_REVIEW_NOTE_BYTES, MAX_REVIEW_TITLE_BYTES,
  reviewInventory, serializeReviewBundle, type ReviewBundle,
} from './bundle';

type Props = {
  workspace: Workspace;
  activeFile: string;
  checkpoint: SourceCheckpoint | null;
  onOpenReview: (bundle: ReviewBundle) => void;
};
type Draft = {
  baseline: SourceCheckpoint;
  baselineLabel: string;
  proposed: Workspace;
  bundle: ReviewBundle;
};

export function ReviewBundleBuilder({ workspace, activeFile, checkpoint, onOpenReview }: Props) {
  const [baseline, setBaseline] = useState<SourceCheckpoint | null>(null);
  const [baselineLabel, setBaselineLabel] = useState('');
  const [title, setTitle] = useState('Scarp workspace changes');
  const [note, setNote] = useState('');
  const [preview, setPreview] = useState<Draft | null>(null);
  const [message, setMessage] = useState('');
  const [reading, setReading] = useState(false);
  const read = useRef<AbortController | null>(null);

  useEffect(() => () => { read.current?.abort(); }, []);

  function installBase(value: SourceCheckpoint, label: string) {
    read.current?.abort();
    read.current = null;
    setReading(false);
    setBaseline(value);
    setBaselineLabel(label);
    setPreview(null);
    setMessage('Recorded a detached baseline. No current source files changed.');
  }

  function takeLocalBaseline() {
    const captured = captureSourceCheckpoint(workspace, activeFile);
    if (!captured) {
      setMessage('Correct the workspace and active file before capturing a review base.');
      return;
    }
    installBase(captured, 'Captured from the current workspace');
  }

  async function chooseBaseline(file: File | undefined) {
    if (!file) return;
    read.current?.abort();
    const request = new AbortController();
    read.current = request;
    setReading(true);
    setMessage('Reading the selected source-only workspace locally…');
    const result = await readBoundedUtf8File(file, MAX_PORTABLE_WORKSPACE_BYTES, request.signal);
    if (request.signal.aborted || read.current !== request) return;
    read.current = null;
    setReading(false);
    if (!result.ok) {
      setMessage(result.error);
      return;
    }
    const imported = parsePortableWorkspace(result.value);
    if (!imported) {
      setMessage('Choose a valid Scarp Playground source-only workspace JSON file.');
      return;
    }
    const snapshot = captureSourceCheckpoint(imported.workspace, imported.activeFile);
    if (!snapshot) {
      setMessage('The imported workspace could not be captured as a review base.');
      return;
    }
    installBase(snapshot, 'Imported source-only workspace');
  }

  function build() {
    if (!baseline) return;
    const candidate = createReviewBundle(baseline.workspace, workspace, { title, note });
    if (!candidate.ok) {
      setPreview(null);
      setMessage(candidate.error);
      return;
    }
    const proposed = captureSourceCheckpoint(workspace, activeFile);
    if (!proposed) {
      setMessage('The current workspace changed before it could be recorded.');
      return;
    }
    setPreview({ baseline, baselineLabel, proposed: proposed.workspace, bundle: candidate.value });
    setMessage('Preview created. Review the source scope before downloading.');
  }

  const usable = preview && preview.baseline === baseline &&
    preview.bundle.title === title && preview.bundle.note === note &&
    sameWorkspaceContents(preview.proposed, workspace);

  function save() {
    if (!usable || !preview) {
      setMessage('Refresh the preview after changing sources, title or note.');
      return;
    }
    const payload = serializeReviewBundle(preview.bundle);
    if (!payload.ok) {
      setMessage(payload.error);
      return;
    }
    if (!window.confirm('Download a local change review containing the old and new text of changed files? ' +
      'Inspect the file before sharing it. Program input and output are not included.')) return;
    const result = downloadLocalText(payload.value, 'scarp-change-review.json', 'json', MAX_REVIEW_BYTES);
    setMessage(result.ok ? 'Started the local review download.' : result.error);
  }

  return (
    <section className="review-builder" aria-label="Create source review bundle">
      <h3>Create a review</h3>
      <p>Capture the starting workspace, make your edits in the normal editor, then review the difference.
        A portable source-only workspace can also be the starting point.</p>
      <div className="review-controls">
        <button type="button" onClick={takeLocalBaseline}>Capture current source as base</button>
        <button type="button" disabled={!checkpoint}
          onClick={() => { if (checkpoint) installBase(checkpoint, 'Existing source checkpoint'); }}>
          Use existing source checkpoint
        </button>
        <label className="review-input-label">
          Import a portable baseline
          <input type="file" accept=".json,application/json" disabled={reading}
            onChange={event => {
              const selected = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              void chooseBaseline(selected);
            }} />
        </label>
      </div>
      {baseline && (
        <>
          <p>Base: {baselineLabel}. {Object.keys(baseline.workspace.files).length} source file(s).
            Entrypoint: <code>{baseline.workspace.entry}</code>.</p>
          <div className="review-fields">
            <label className="review-input-label">
              Review title
              <input value={title} maxLength={MAX_REVIEW_TITLE_BYTES}
                onChange={event => setTitle(event.target.value)} />
            </label>
            <label className="review-input-label">
              Optional review note
              <textarea value={note} rows={3} maxLength={MAX_REVIEW_NOTE_BYTES}
                onChange={event => setNote(event.target.value)} />
            </label>
          </div>
          <div className="review-controls">
            <button type="button" className="button-primary" onClick={build}>Preview current edits</button>
            <button type="button" onClick={() => {
              setBaseline(null);
              setPreview(null);
              setMessage('Discarded the in-memory review base.');
            }}>Discard base</button>
          </div>
        </>
      )}
      {preview && (
        <section className="review-summary-panel" aria-label="Export review preview">
          <h4>{preview.bundle.title}</h4>
          {(() => {
            const stats = reviewInventory(preview.bundle);
            return <p>{stats.added} added, {stats.edited} edited, {stats.removed} removed.
              {' '}{stats.beforeBytes} old bytes and {stats.afterBytes} proposed bytes.
              {stats.changesEntry && ' The entrypoint changes.'}</p>;
          })()}
          {!usable && <p role="status">Preview is stale. Rebuild it before exporting.</p>}
          <ul className="review-short-paths">
            {preview.bundle.changes.map(change => <li key={change.path}><code>{change.path}</code></li>)}
          </ul>
          <p>Changed-file source text is included. Unchanged files, terminal input and results are excluded.</p>
          <div className="review-controls">
            <button type="button" onClick={save} disabled={!usable}>Download change review JSON</button>
            <button type="button" disabled={!usable} onClick={() => onOpenReview(preview.bundle)}>
              Open this review without saving
            </button>
          </div>
        </section>
      )}
      <p role="status" className="review-status">{message}</p>
    </section>
  );
}
