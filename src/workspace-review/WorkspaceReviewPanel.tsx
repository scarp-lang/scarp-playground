import { useEffect, useMemo, useRef, useState } from 'react';
import type { Workspace } from '../workspace';
import { sameWorkspaceContents } from '../session-safety';
import type { SourceCheckpoint } from '../source-checkpoint';
import { downloadLocalText, readBoundedUtf8File } from '../local-transfer';
import { MAX_REVIEW_BYTES, parseReviewBundle, type ReviewBundle } from './bundle';
import {
  chooseReviewEntry, chooseReviewFile, createWorkspaceReviewPlan, initialReviewChoices,
  keepAllReviewChoices, unresolvedReviewChoices,
  type EntryDecision, type FileDecision, type FileReviewStatus,
  type WorkspaceReviewChoices, type WorkspaceReviewPlan,
} from './plan';
import {
  MAX_REVIEW_REPORT_BYTES, previewWorkspaceReview, workspaceReviewSummary,
  type WorkspaceReviewPreview,
} from './inspection';
import { ReviewBundleBuilder } from './ReviewBundleBuilder';
import { ReviewSourceDetail } from './ReviewSourceDetail';
import './workspace-review.css';

type Props = {
  workspace: Workspace;
  activeFile: string;
  busy: boolean;
  checkpoint: SourceCheckpoint | null;
  onNavigate: (path: string, line: number) => void;
  onApply: (
    plan: WorkspaceReviewPlan,
    choices: WorkspaceReviewChoices,
    acknowledgeRisk: boolean,
  ) => Promise<{ ok: boolean; message: string }>;
  onClose: () => void;
};

type ReviewSession = {
  plan: WorkspaceReviewPlan;
  choices: WorkspaceReviewChoices;
  preview: WorkspaceReviewPreview | null;
  risk: boolean;
};

type ReviewFilter = 'all' | 'pending' | 'conflict' | 'already-applied';

const statusText: Record<FileReviewStatus, string> = {
  ready: 'Ready',
  'already-applied': 'Already present',
  'merge-ready': 'Combined preview available',
  conflict: 'Needs a decision',
};

const decisionText: Record<FileDecision, string> = {
  'keep-local': 'Keep local',
  'take-incoming': 'Use incoming',
  'take-merged': 'Use combined text',
};

function outputAction(t: 'add' | 'delete' | 'replace' | 'unchanged'): string {
  return t === 'add' ? 'Add' : t === 'delete' ? 'Delete' : t === 'replace' ? 'Replace' : 'Keep';
}

function changedChoices(
  session: ReviewSession, choices: WorkspaceReviewChoices,
): ReviewSession {
  return { ...session, choices, preview: null, risk: false };
}

export function WorkspaceReviewPanel({ workspace, activeFile, busy, checkpoint, onNavigate, onApply, onClose }: Props) {
  const [tab, setTab] = useState<'review' | 'create'>('review');
  const [session, setSession] = useState<ReviewSession | null>(null);
  const [message, setMessage] = useState('');
  const [filter, setFilter] = useState<ReviewFilter>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const [reading, setReading] = useState(false);
  const [applying, setApplying] = useState(false);
  const readController = useRef<AbortController | null>(null);
  const latest = useRef(workspace);
  const mounted = useRef(true);
  latest.current = workspace;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; readController.current?.abort(); };
  }, []);

  const current = !!session && sameWorkspaceContents(session.plan.baseline, workspace);
  const unresolved = session ? unresolvedReviewChoices(session.plan, session.choices) : null;
  const frozen = !current || busy || reading || applying;
  const visible = useMemo(() => {
    if (!session || !unresolved) return [];
    const waiting = new Set(unresolved.paths);
    const term = query.trim().toLowerCase();
    return session.plan.files.filter(row => (
      (!term || row.path.toLowerCase().includes(term)) &&
      (filter === 'all' || (filter === 'pending' && waiting.has(row.path)) ||
        filter === row.status)
    ));
  }, [session, unresolved, query, filter]);
  const picked = visible.find(file => file.path === selected) ?? visible[0];

  function openBundle(bundle: ReviewBundle, snapshot: Workspace) {
    const result = createWorkspaceReviewPlan(snapshot, bundle);
    if (!result.ok) {
      setMessage(result.error);
      return;
    }
    const next = result.value;
    setSession({ plan: next, choices: initialReviewChoices(next), preview: null, risk: false });
    setSelected(next.files[0]?.path ?? '');
    setQuery('');
    setFilter('all');
    setTab('review');
    setMessage('Review loaded. No changes have been applied.');
  }

  async function receive(file?: File) {
    if (!file || applying) return;
    readController.current?.abort();
    const handle = new AbortController();
    readController.current = handle;
    const base = latest.current;
    setReading(true);
    setMessage('Reading the selected review locally…');
    const loaded = await readBoundedUtf8File(file, MAX_REVIEW_BYTES, handle.signal);
    if (!mounted.current || handle.signal.aborted || readController.current !== handle) return;
    readController.current = null;
    setReading(false);
    if (!loaded.ok) {
      setMessage(loaded.error);
      return;
    }
    if (!sameWorkspaceContents(base, latest.current)) {
      setMessage('Workspace changed during the file read. Select the review again.');
      return;
    }
    const parsed = parseReviewBundle(loaded.value);
    if (!parsed.ok) {
      setMessage(parsed.error);
      return;
    }
    openBundle(parsed.value, latest.current);
  }

  function choice(path: string, value?: FileDecision) {
    if (frozen) return;
    setSession(previous=>previous ? changedChoices(previous,
      chooseReviewFile(previous.plan, previous.choices, path, value)) : null);
  }

  function entry(value?: EntryDecision) {
    if (frozen) return;
    setSession(previous=>previous ? changedChoices(previous,
      chooseReviewEntry(previous.plan, previous.choices, value)) : null);
  }

  function prepare() {
    if (!session || frozen) return;
    const next = previewWorkspaceReview(latest.current, session.plan, session.choices);
    if (!next.ok) {
      setMessage(next.error);
      return;
    }
    setSession({ ...session, preview: next.value, risk: false });
    setMessage('The selected result was previewed without modifying the workspace.');
  }

  async function apply() {
    if (!session?.preview || frozen ||
        (session.preview.requiresAcknowledgement && !session.risk)) return;
    const saved = session;
    if (!saved.preview!.applied.changedPaths.length && !saved.preview!.applied.entryChanged) {
      setMessage('The selected review does not change any files or the entrypoint.');
      return;
    }
    setApplying(true);
    try {
      const result = await onApply(saved.plan,saved.choices,saved.risk);
      if (!mounted.current) return;
      setMessage(result.message);
      if (result.ok) setSession(null);
    } catch {
      if (mounted.current) setMessage('The selected review could not be verified. No review was applied.');
    } finally {
      if (mounted.current) setApplying(false);
    }
  }

  function saveSummary() {
    if (!session?.preview || !current) return;
    const text = workspaceReviewSummary(session.preview);
    const result = downloadLocalText(text, 'scarp-change-review-summary.txt','text',MAX_REVIEW_REPORT_BYTES);
    setMessage(result.ok ? 'Started the summary download. It contains file paths but no source text.' : result.error);
  }

  return (
    <section id="workspace-review-panel" className="project-search workspace-review"
      aria-label="Review a workspace change">
      <header className="project-search-bar">
        <div>
          <h2>Workspace change review</h2>
          <p>Exchange and inspect source changes locally. Opening a review never runs code.</p>
        </div>
        <button type="button" onClick={onClose}>Close change review</button>
      </header>
      <nav className="review-badge-row" aria-label="Change review mode">
        <button type="button" aria-pressed={tab === 'review'} onClick={()=>setTab('review')}>Review incoming</button>
        <button type="button" aria-pressed={tab === 'create'} onClick={()=>setTab('create')}>Create review</button>
      </nav>
      {tab === 'create' && (
        <ReviewBundleBuilder workspace={workspace} activeFile={activeFile} checkpoint={checkpoint}
          onOpenReview={bundle=>openBundle(bundle,latest.current)} />
      )}
      {tab === 'review' && (
        <>
          <div className="review-controls">
            <label className="review-input-label">
              Open a local change review JSON
              <input type="file" accept=".json,application/json" disabled={applying}
                onChange={event => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  void receive(file);
                }} />
            </label>
            {session && <button type="button" disabled={applying} onClick={()=>{
              setSession(null);
              setMessage('Clear: the in-memory review was discarded.');
            }}>Discard incoming review</button>}
          </div>
          {session && (
            <section className="review-session" aria-label="Loaded change review">
              <h3>{session.plan.bundle.title}</h3>
              {session.plan.bundle.note && <p className="review-note">{session.plan.bundle.note}</p>}
              {!current && (
                <div role="status" className="review-warning">
                  The workspace changed. Refresh the comparison to rereview against the current files.
                  <button type="button" disabled={busy || applying || reading}
                    onClick={() => openBundle(session.plan.bundle,latest.current)}>
                    Refresh comparison and reset choices
                  </button>
                </div>
              )}
              <div className="review-entry-card">
                <h4>Entrypoint</h4>
                <p>Recorded base: <code>{session.plan.entry.baseline}</code>.
                  Local: <code>{session.plan.entry.current}</code>.
                  Incoming: <code>{session.plan.entry.incoming}</code>.</p>
                {['ready','conflict'].includes(session.plan.entry.status) && (
                  <label>
                    Entrypoint choice
                    <select disabled={frozen} value={session.choices.entry ?? ''}
                      onChange={e=>entry(e.currentTarget.value ? e.currentTarget.value as EntryDecision : undefined)}>
                      <option value="">Choose explicitly</option>
                      <option value="keep-entry">Keep the local entrypoint</option>
                      <option value="take-entry">Use incoming entrypoint</option>
                    </select>
                  </label>
                )}
              </div>
              <div className="review-controls">
                <label>Filter source paths
                  <input value={query} maxLength={128} onChange={e=>setQuery(e.target.value)} />
                </label>
                <label>Show
                  <select value={filter} onChange={e=>setFilter(e.target.value as ReviewFilter)}>
                    <option value="all">All file changes</option>
                    <option value="pending">Unresolved choices</option>
                    <option value="conflict">Conflicts</option>
                    <option value="already-applied">Already present</option>
                  </select>
                </label>
                <button type="button" disabled={frozen} onClick={()=>{
                  setSession(changedChoices(session,keepAllReviewChoices(session.plan)));
                }}>Keep all local first</button>
              </div>
              <div className="review-twin">
                <section aria-label="Review file choices" className="review-file-list">
                  {visible.length === 0 && <p>No changed files match this view.</p>}
                  <ul>
                    {visible.map(file=>(
                      <li key={file.path} className={picked?.path === file.path ? 'review-file-selected' : ''}>
                        <button type="button" aria-pressed={picked?.path === file.path}
                          onClick={()=>setSelected(file.path)}>{file.path}</button>
                        <p>{statusText[file.status]} · {file.localBytes} → {file.proposedBytes} UTF-8 bytes</p>
                        {file.available.length > 1 && (
                          <label>
                            <span>Choice for {file.path}</span>
                            <select disabled={frozen} value={session.choices.files[file.path] ?? ''}
                              onChange={e=>choice(file.path,e.currentTarget.value ? e.currentTarget.value as FileDecision : undefined)}>
                              <option value="">Leave unresolved</option>
                              {file.available.map(value=><option key={value} value={value}>{decisionText[value]}</option>)}
                            </select>
                          </label>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
                {picked && <ReviewSourceDetail key={picked.path} file={picked} onNavigate={onNavigate} />}
              </div>
              <div className="review-controls">
                <span>{unresolved?.paths.length ?? 0} unresolved source choice(s)
                  {unresolved?.entry && ', plus the entrypoint'}.</span>
                <button type="button" className="button-primary"
                  disabled={frozen || !!unresolved?.paths.length || !!unresolved?.entry}
                  onClick={prepare}>Preview selected result</button>
              </div>
              {session.preview && (
                <section className="review-summary-panel" aria-label="Selected review result">
                  <h4>Selected result</h4>
                  <p>{session.preview.applied.changedPaths.length} source file(s) change.
                    {session.preview.applied.entryChanged && ' Entrypoint changes to '}
                    {session.preview.applied.entryChanged && <code>{session.preview.applied.workspace.entry}</code>}</p>
                  <ul className="review-short-paths">
                    {session.preview.applied.selections.filter(row=>row.action !== 'unchanged')
                      .map(row=><li key={row.path}>{outputAction(row.action)} <code>{row.path}</code></li>)}
                  </ul>
                  <p>Source size {session.preview.applied.beforeBytes} → {session.preview.applied.afterBytes} bytes.</p>
                  {session.preview.findings.status === 'complete'
                    ? <p>{session.preview.findings.newRiskCount} new advisory import or structural finding(s).</p>
                    : <p>The advisory comparison was incomplete. It cannot prove that imports are safe.</p>}
                  {session.preview.findings.findings.length > 0 && (
                    <ul className="review-findings">
                      {session.preview.findings.findings.map(finding=>(
                        <li key={finding.id}><strong>{finding.code}</strong> {finding.path ?? 'Workspace'}: {finding.message}</li>
                      ))}
                    </ul>
                  )}
                  {session.preview.requiresAcknowledgement && (
                    <label className="review-warning">
                      <input type="checkbox" checked={session.risk} disabled={frozen}
                        onChange={e=>setSession({...session,risk:e.currentTarget.checked})} />
                      I reviewed the advisory findings and will verify the candidate before running.
                    </label>
                  )}
                  <p>Application updates local source only. It retains one bulk undo and never starts execution.</p>
                  <div className="review-controls">
                    <button type="button" disabled={!current} onClick={saveSummary}>Download source-free summary</button>
                    <button type="button" className="button-primary"
                      disabled={frozen || (session.preview.requiresAcknowledgement && !session.risk)}
                      onClick={()=>void apply()}>
                      {applying ? 'Applying reviewed changes…' : 'Apply reviewed changes'}
                    </button>
                  </div>
                </section>
              )}
            </section>
          )}
        </>
      )}
      <p role="status" className="review-status">{message}</p>
    </section>
  );
}
