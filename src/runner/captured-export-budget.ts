import { measureUtf8 } from '../utf8';
import { MAX_OUTPUT_BYTES } from './protocol';

export const MAX_MEMORY_DOWNLOAD_BYTES = 64 * 1024;

export function capturedTranscriptBytes(parts: readonly string[]): number | null {
  // A few bytes for labels/newlines outside the validated stdout/stderr cap.
  let available = MAX_OUTPUT_BYTES + 32;
  for (const part of parts) {
    const measured = measureUtf8(part, available);
    if (!measured.ok) return null;
    available -= measured.bytes;
  }
  return MAX_OUTPUT_BYTES + 32 - available;
}

export interface CapturedFileWriter {
  write(bytes: Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}
export type CapturedFileHandle = { createWritable(): Promise<CapturedFileWriter> };
export type CapturePicker = (options: { suggestedName: string }) => Promise<CapturedFileHandle>;

export const CAPTURE_PICKER_OPTIONS = { suggestedName: 'scarp-result.txt' };
