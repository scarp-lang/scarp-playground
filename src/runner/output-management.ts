import { capturedTranscriptBytes, CAPTURE_PICKER_OPTIONS, type CapturePicker } from './captured-export-budget';
import { MAX_OUTPUT_BYTES } from './protocol';

export const OUTPUT_PREVIEW_BYTES = 16 * 1024;
export const OUTPUT_PREVIEW_LINES = 200;
export const OUTPUT_WRITE_CHARS = 8 * 1024;

export type OutputPreview = Readonly<{
  text: string;
  bytes: number;
  lines: number;
  visibleBytes: number;
  visibleLines: number;
  limited: boolean;
}>;

/** The compiler had already completed in memory. This only bounds display.
 * Count LF, CRLF and standalone CR as line endings; preserve their exact bytes.
 */
export function previewCapturedOutput(value: string): OutputPreview | null {
  if (value.length > MAX_OUTPUT_BYTES) return null;
  let bytes = 0, lines = 0, visibleBytes = 0, visibleLines = 0, end = 0;
  let atLineStart = true, limited = false;
  for (let i = 0; i < value.length;) {
    const unit = value.charCodeAt(i);
    const newline = unit === 10 || unit === 13;
    let length = 1;
    let size = unit < 0x80 ? 1 : unit < 0x800 ? 2 : 3;
    if (unit === 13 && value.charCodeAt(i + 1) === 10) {
      length = 2;
      size = 2;
    } else if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return null;
      length = 2;
      size = 4;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) return null;
    i += length;
    bytes += size;
    if (bytes > MAX_OUTPUT_BYTES) return null;
    if (atLineStart) lines++;
    atLineStart = newline;
    if (!limited && bytes <= OUTPUT_PREVIEW_BYTES && lines <= OUTPUT_PREVIEW_LINES) {
      end = i;
      visibleBytes = bytes;
      visibleLines = lines;
    } else {
      limited = true;
    }
  }
  return { text: value.slice(0, end), bytes, lines, visibleBytes, visibleLines, limited };
}

/** Write a previously captured transcript in bounded chunks, not a WASM stream.
 * Await every write for backpressure and never silently fall back to a Blob.
 */
export async function saveCapturedTranscript(
  parts: readonly string[],
  picker: CapturePicker,
  signal: AbortSignal,
  progress: (written: number, total: number, finalizing: boolean) => void,
): Promise<void> {
  const total = capturedTranscriptBytes(parts);
  if (total === null) throw new RangeError('Captured transcript exceeds the browser budget.');
  signal.throwIfAborted();
  // Initiate directly in the button handler's user activation, before any
  // async storage or compiler operation.
  const handle = await picker(CAPTURE_PICKER_OPTIONS);
  signal.throwIfAborted();
  const writer = await handle.createWritable();
  const encoder = new TextEncoder();
  let written = 0;
  let aborted: Promise<void> | undefined;
  const abort = () => {
    aborted ??= Promise.resolve().then(() => writer.abort()).catch(() => {});
    return aborted;
  };
  const requestAbort = () => { void abort(); };
  signal.addEventListener('abort', requestAbort, { once: true });
  try {
    signal.throwIfAborted();
    progress(0, total, false);
    for (const part of parts) {
      for (let i = 0; i < part.length;) {
        signal.throwIfAborted();
        let end = Math.min(i + OUTPUT_WRITE_CHARS, part.length);
        // TextEncoder would replace a split surrogate pair. Never split it.
        const last = part.charCodeAt(end - 1);
        if (end < part.length && last >= 0xd800 && last <= 0xdbff) end--;
        const chunk = encoder.encode(part.slice(i, end));
        await writer.write(chunk);
        signal.throwIfAborted();
        written += chunk.byteLength;
        progress(written, total, false);
        i = end;
      }
    }
    signal.throwIfAborted();
    // A successful close replaces the destination. Don't report "cancelled"
    // after commit, and don't try to race an abort against close.
    signal.removeEventListener('abort', requestAbort);
    progress(written, total, true);
    await writer.close();
  } catch (error) {
    await abort();
    throw error;
  } finally {
    signal.removeEventListener('abort', requestAbort);
  }
}

// No version or platform guess: the currently pinned compiler exports only
// one-shot JSON, and no stoppable/acknowledged streaming producer is wired.
export const RUN_TO_FILE_UNAVAILABLE =
  'Generate & Download TXT requires a streaming compiler. This Playground uses buffered execution. ' +
  'No program was started and no file was selected. For large generation, use the Scarp CLI.';
