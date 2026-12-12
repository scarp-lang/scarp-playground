import { useEffect, useRef, useState } from 'react';
import type { Workspace } from './workspace';
import { isUtf8Text } from './utf8';
import { begin, supportsManagedRun, type ManagedResult, type ManagedRun } from './runner/managed-js-pi-client.mjs';
import { RUN_TO_FILE_UNAVAILABLE } from './runner/output-management';

type ManagedPhase = { kind: 'checking' | 'ready' | 'unavailable' } | { kind: 'running'; bytes?: number } |
  { kind: 'paused'; bytes: number } | { kind: 'done'; result: ManagedResult };
type Props = {
  workspace: Workspace;
  stdin: string;
  prompts: boolean;
  running: boolean;
  onNotice: (text: string) => void;
};
export function ManagedOutputControls({ workspace, stdin, prompts, running, onNotice }: Props) {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [phase, setPhase] = useState<ManagedPhase>({ kind: 'checking' });
  const [picking, setPicking] = useState(false);
  const current = useRef<ManagedRun | null>(null);
  const source = workspace.files[workspace.entry];
  const eligible = Object.keys(workspace.files).length === 1 && !stdin && !prompts && isUtf8Text(source, 32768);

  useEffect(() => {
    const controller = new AbortController();
    void supportsManagedRun(controller.signal).then(available => {
      if (controller.signal.aborted) return;
      setSupported(available);
      setPhase({ kind: available ? 'ready' : 'unavailable' });
    });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    setPhase(previous => previous.kind === 'checking' || previous.kind === 'unavailable'
      ? previous : { kind: 'ready' });
    return () => {
      const job = current.current;
      current.current = null;
      void job?.cancel?.();
    };
  }, [workspace, stdin, prompts]);

  function start() {
    if (!supported || !eligible || running || current.current) return;
    setPhase({ kind: 'running' });
    try {
      const job = begin(source, { observe: event => {
        if (current.current !== job) return;
        if (event.kind === 'paused') setPhase({ kind: 'paused', bytes: event.bytes });
        if (event.kind === 'progress') setPhase({ kind: 'running', bytes: event.bytes });
      } });
      current.current = job;
      void job.result.then(result => {
        if (current.current !== job) return;
        current.current = null;
        setPhase({ kind: 'done', result });
      });
    } catch {
      current.current = null;
      setPhase({ kind: 'ready' });
      onNotice('The managed compiler could not start. No file was created.');
    }
  }

  async function resume() {
    const job = current.current;
    if (phase.kind !== 'paused' || !job?.resumeWithUserFile || picking) return;
    setPicking(true);
    try {
      if (await job.resumeWithUserFile()) {
        if (current.current === job) setPhase(previous => previous.kind === 'running' ? previous : { kind: 'running' });
      } else if (current.current === job) {
        onNotice('No destination was confirmed. The program is still paused.');
      }
    } finally { setPicking(false); }
  }

  if (!supported) return <button type="button" disabled={supported === null}
    onClick={() => onNotice(RUN_TO_FILE_UNAVAILABLE)}>Generate &amp; Download TXT</button>;
  const busy = phase.kind === 'running' || phase.kind === 'paused';
  const receipt = phase.kind === 'done' ? phase.result : null;
  return <>
    <p>Experimental live output: one source file, no browser input, up to 8 MiB to a file you select.
      The engine may stop sooner at its work or output limits. Free disk space cannot be verified by the browser.</p>
    {!eligible && <p>Use a single UTF-8 source of at most 32 KiB, without buffered input or prompts.</p>}
    <button type="button" onClick={start} disabled={!eligible || running || busy || picking}>Run with output choices</button>
    {busy && <button type="button" onClick={() => void current.current?.cancel?.()}>Cancel live output</button>}
    {phase.kind === 'running' && <p role="status">{phase.bytes == null ? 'Managed execution in progress…' :
      phase.bytes + ' UTF-8 bytes accepted by the selected writer…'}</p>}
    {phase.kind === 'paused' && <>
      <p role="status">Paused before the next output statement. Retained {phase.bytes} UTF-8 bytes.</p>
      <button type="button" disabled={picking} onClick={() => void resume()}>Generate &amp; Download TXT</button>
      <button type="button" disabled={picking} onClick={() => void current.current?.displayOnly?.()}>Keep limited preview</button>
    </>}
    {receipt && <div role="status">
      {receipt.kind === 'complete' ? <p>{receipt.prefix?.length
        ? 'Execution completed within the preview limit.'
        : receipt.bytes === 0 ? 'Execution completed without output.' : 'Saved ' + receipt.bytes + ' UTF-8 bytes to the selected file.'}</p>
        : <p>{receipt.kind === 'limited' ? 'Execution stopped at the preview limit; this is not complete output.'
          : receipt.reason === 'byte limit' ? 'Output limit reached. No complete file was confirmed. Use the Scarp CLI for larger generation.'
          : 'Execution did not complete. No complete output file was confirmed.'}</p>}
      {receipt.prefix?.length ? <pre>{receipt.prefix.map(part => new TextDecoder().decode(part)).join('')}</pre> : null}
    </div>}
  </>;
}
