import { describe, expect, test, vi } from 'vitest';
import { MAX_OUTPUT_BYTES, decodeWorkerResult } from '../src/runner/protocol';
import { consoleTranscript, consoleTranscriptParts } from '../src/runner/transcript';
import { capturedTranscriptBytes } from '../src/runner/captured-export-budget';
import { OUTPUT_PREVIEW_BYTES, OUTPUT_PREVIEW_LINES, OUTPUT_WRITE_CHARS,
  previewCapturedOutput, saveCapturedTranscript } from '../src/runner/output-management';

describe('bounded rendering of completed buffered output', () => {
  test('preserves Unicode and CRLF without inventing a final blank line', () => {
    const value = 'नमस्ते\r\n🧪\rतीसरा\n';
    expect(previewCapturedOutput(value)).toEqual({
      text: value, bytes: new TextEncoder().encode(value).byteLength, lines: 3,
      visibleBytes: new TextEncoder().encode(value).byteLength, visibleLines: 3, limited: false,
    });
  });

  test('enforces byte and line thresholds independently, without cutting a scalar or CRLF', () => {
    for (const atom of ['🧪', '\r\n']) {
      const value = 'x'.repeat(OUTPUT_PREVIEW_BYTES - 1) + atom + 'end';
      expect(previewCapturedOutput(value)).toMatchObject({
        text: 'x'.repeat(OUTPUT_PREVIEW_BYTES - 1), visibleBytes: OUTPUT_PREVIEW_BYTES - 1, limited: true,
      });
    }
    expect(previewCapturedOutput('ñ'.repeat(OUTPUT_PREVIEW_BYTES / 2))).toMatchObject({
      bytes: OUTPUT_PREVIEW_BYTES, visibleBytes: OUTPUT_PREVIEW_BYTES, limited: false,
    });
    expect(previewCapturedOutput('x\n'.repeat(1_000))).toMatchObject({
      text: 'x\n'.repeat(OUTPUT_PREVIEW_LINES), lines: 1_000, visibleLines: OUTPUT_PREVIEW_LINES,
      limited: true,
    });
    expect(previewCapturedOutput('x'.repeat(MAX_OUTPUT_BYTES))).toMatchObject({
      bytes: MAX_OUTPUT_BYTES, visibleBytes: OUTPUT_PREVIEW_BYTES, limited: true,
    });
    expect(previewCapturedOutput('x'.repeat(MAX_OUTPUT_BYTES + 1))).toBeNull();
    expect(previewCapturedOutput('a\ud800')).toBeNull();
  });

  test('oversized or partial failed worker output stays unavailable, not a completed preview', () => {
    for (const reply of [
      { ok: true, stdout: 'x'.repeat(MAX_OUTPUT_BYTES + 1), stderr: '' },
      { ok: false, stdout: 'partial prefix', stderr: '', error: 'output budget' },
    ]) {
      const result = decodeWorkerResult(reply);
      expect(result).toMatchObject({ ok: false, stdout: '', stderr: '' });
      expect(consoleTranscript(result, 'run')).not.toContain('partial prefix');
    }
  });
});

describe('native writer for a completed bounded capture', () => {
  function setup() {
    const chunks: Uint8Array[] = [];
    const writer = {
      write: vi.fn(async (bytes: Uint8Array) => { chunks.push(bytes); }),
      close: vi.fn(async () => {}),
      abort: vi.fn(async () => {}),
    };
    const createWritable = vi.fn(async () => writer);
    const picker = vi.fn(async () => ({ createWritable }));
    return { chunks, writer, picker, createWritable };
  }

  test('writes the complete transcript in ordered bounded chunks, including split-surrogate edge', async () => {
    const result = { ok: true, stdout: 'x'.repeat(OUTPUT_WRITE_CHARS - 1) + '🧪\r\n', stderr: 'नमस्ते\n' };
    const parts = consoleTranscriptParts(result, 'run')!;
    const { picker, writer, chunks } = setup();
    const progress = vi.fn();
    await saveCapturedTranscript(parts, picker, new AbortController().signal, progress);
    const transcript = consoleTranscript(result, 'run')!;
    expect(chunks.map(chunk => new TextDecoder().decode(chunk)).join('')).toBe(transcript);
    expect(chunks.every(chunk => chunk.byteLength <= OUTPUT_WRITE_CHARS * 3)).toBe(true);
    const total = new TextEncoder().encode(transcript).byteLength;
    expect(capturedTranscriptBytes(parts)).toBe(total);
    expect(progress.mock.calls.at(-1)).toEqual([total, total, true]);
    expect(writer.close).toHaveBeenCalledTimes(1);
    expect(writer.abort).not.toHaveBeenCalled();
  });

  test('enforces backpressure and aborts a pending write without closing or writing the suffix', async () => {
    const { picker, writer } = setup();
    const controller = new AbortController();
    let release!: () => void;
    let opened!: () => void;
    const writeStarted = new Promise<void>(resolve => { opened = resolve; });
    writer.write.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; opened(); }));
    const saving = saveCapturedTranscript(['x'.repeat(OUTPUT_WRITE_CHARS * 3)], picker, controller.signal, vi.fn());
    await writeStarted;
    expect(writer.write).toHaveBeenCalledTimes(1);
    controller.abort();
    release();
    await expect(saving).rejects.toMatchObject({ name: 'AbortError' });
    expect(writer.abort).toHaveBeenCalledTimes(1);
    expect(writer.close).not.toHaveBeenCalled();
    expect(writer.write).toHaveBeenCalledTimes(1);
  });

  test('write errors abort and never close; oversized data never opens the picker', async () => {
    const { picker, writer } = setup();
    writer.write.mockRejectedValueOnce(new DOMException('no space', 'QuotaExceededError'));
    await expect(saveCapturedTranscript(['output'], picker, new AbortController().signal, vi.fn()))
      .rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect(writer.abort).toHaveBeenCalledOnce();
    expect(writer.close).not.toHaveBeenCalled();
    picker.mockClear();
    await expect(saveCapturedTranscript(['x'.repeat(MAX_OUTPUT_BYTES + 33)],
      picker, new AbortController().signal, vi.fn())).rejects.toBeInstanceOf(RangeError);
    expect(picker).not.toHaveBeenCalled();
  });

  test('cancellation while the picker is open never creates a writer', async () => {
    const { createWritable } = setup();
    const controller = new AbortController();
    let picked!: () => void;
    const picker = vi.fn(() => new Promise<{ createWritable: typeof createWritable }>(
      resolve => { picked = () => resolve({ createWritable }); }));
    const saving = saveCapturedTranscript(['output'], picker, controller.signal, vi.fn());
    controller.abort();
    picked();
    await expect(saving).rejects.toMatchObject({ name: 'AbortError' });
    expect(createWritable).not.toHaveBeenCalled();
  });
});
