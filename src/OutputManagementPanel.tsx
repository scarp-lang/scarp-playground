import { useMemo } from 'react';
import { OUTPUT_PREVIEW_BYTES, OUTPUT_PREVIEW_LINES, previewCapturedOutput } from './runner/output-management';

import type { Workspace } from './workspace';
import { ManagedOutputControls } from './ManagedOutputControls';

export function OutputManagementPanel({ running, onRun, onNotice, onCancel, workspace, stdin, prompts }: {
  running: boolean;
  workspace: Workspace;
  stdin: string;
  prompts: boolean;
  onRun: () => void;
  onNotice: (text: string) => void;
  onCancel: () => void;
}) {
  return <>
    <p>The standard compiler buffers output. The browser cannot predict the output size of arbitrary code.
      Standard Run has a 1 MiB capture ceiling plus print and work limits.</p>
    <p>Limited display shows up to {OUTPUT_PREVIEW_BYTES / 1024} KiB and {OUTPUT_PREVIEW_LINES} lines
      per stream. It never changes the captured bytes. A failed run has no captured partial output.</p>
    <div className="output-management-actions">
      <button type="button" onClick={onRun} disabled={running}>Display limited output</button>
      <ManagedOutputControls {...{ workspace, stdin, prompts, running, onNotice }} />
      {running && <button type="button" onClick={() => {
        onCancel();
        onNotice('Execution cancelled. This buffered compiler does not retain a partial result.');
      }}>Cancel output run</button>}
    </div>
    <p><a href="https://scarp-lang.github.io/scarp-docs/">Scarp CLI documentation</a></p>
  </>;
}

export function CapturedOutputPreview({ stdout, stderr }: { stdout: string; stderr: string }) {
  const previews = useMemo(() => ({
    stdout: previewCapturedOutput(stdout),
    stderr: previewCapturedOutput(stderr),
  }), [stdout, stderr]);
  return <>{(['stdout', 'stderr'] as const).map(stream => {
    const preview = previews[stream];
    if (!preview?.bytes) return null;
    return <div key={stream}>
      {preview.limited && <p className="terminal-muted">
        {stream} display preview: {preview.visibleLines} of {preview.lines} lines,{' '}
        {preview.visibleBytes} of {preview.bytes} UTF-8 bytes.
        The rest is in the captured result, not rendered here.
      </p>}
      <pre className={stream} aria-live={preview.limited ? 'off' : undefined}>{preview.text}</pre>
    </div>;
  })}</>;
}

export function OutputSaveStatus({ written, total, finalizing, onCancel }: {
  written: number;
  total: number;
  finalizing: boolean;
  onCancel: () => void;
}) {
  return <div className="output-management-save" role="status">
    {finalizing ? 'Finalizing the local file…' :
      'Saving captured transcript: ' + written + ' of ' + total + ' UTF-8 bytes'}
    {!finalizing && <button type="button" onClick={onCancel}>Cancel save</button>}
  </div>;
}
