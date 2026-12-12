/* global crypto, Worker, WebAssembly, URL, isSecureContext, window, clearTimeout, setTimeout, fetch */
import { claimCompilerWorker } from './worker-slot';
import { isUtf8Text } from '../utf8';

export async function supportsManagedRun(signal) {
  if (!isSecureContext || typeof window.showSaveFilePicker !== 'function' ||
      typeof WebAssembly.Suspending !== 'function' || typeof WebAssembly.promising !== 'function') return false;
  try {
    const response = await fetch(import.meta.env.BASE_URL + 'compiler/scarp-managed-proof.wasm', { method: 'HEAD', signal });
    return response.ok && response.headers.get('content-type')?.includes('application/wasm') === true;
  } catch { return false; }
}

const MAX_EVENT = 64 * 1024;
const MAX_RUN = 8 * 1024 * 1024;
const PROGRESS_STEP = 64 * 1024;
const MAX_PREFIX = 64 * 1024;

export function begin(source, policy = {}) {
  const prefixCap = policy.prefixCap ?? 16384;
  const max = policy.max ?? MAX_RUN;
  if (typeof source !== 'string' || !isUtf8Text(source, 32768) ||
      ![prefixCap, max].every(Number.isSafeInteger) ||
      prefixCap < 0 || prefixCap > MAX_PREFIX || max < 1 || max > MAX_RUN) throw Error('invalid request');
  const id = crypto.randomUUID();
  let worker, settle, active = true, paused, loading = false, committing = false;
  let bytes = 0, stdout = 0, stderr = 0, seq = 0, statements = 0, prefix = [], lines = 0, progressAt = PROGRESS_STEP, timer, writer, started = false;
  let releaseSlot = () => {};
  const result = new Promise(resolve => { settle = resolve; });
  const notify = message => { policy.observe?.(message); };
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { void stop('failed', 'deadline'); }, 30000);
  };
  const stop = async (kind, reason, fields = {}) => {
    if (!active) return;
    active = false;
    clearTimeout(timer);
    worker?.terminate();
    releaseSlot();
    paused = undefined;
    let cleanup = true;
    if (writer && !committing) {
      try { await writer.abort(); } catch { cleanup = false; }
    }
    settle({ kind, reason, bytes, events: seq, statements, cleanup, ...fields });
  };
  const finish = async () => {
    committing = true;
    worker?.terminate();
    releaseSlot();
    try {
      await writer?.close();
      writer = undefined;
      await stop('complete', null, { stdout, stderr, prefix });
    } catch {
      committing = false;
      await stop('failed', 'close');
    }
  };
  function ack(frame) {
    if (!active) return;
    seq++;
    statements += frame.statements;
    bytes += frame.packet.length;
    if (frame.channel === 0) stdout += frame.packet.length;
    else stderr += frame.packet.length;
    worker.postMessage({ kind: 'ack', id, seq, batch: Boolean(writer) });
    if (writer && bytes >= progressAt) {
      progressAt = (Math.floor(bytes / PROGRESS_STEP) + 1) * PROGRESS_STEP;
      notify({ kind: 'progress', bytes });
    }
  }
  async function resumeWithHandle(handle) {
    if (!active || !paused || loading || writer) return false;
    loading = true;
    try {
      const newWriter = await handle.createWritable();
      if (!active) { await newWriter.abort(); return false; }
      writer = newWriter;
      // The previously acknowledged prefix is retained until written. The
      // worker is still stopped at exactly one pending output statement.
      for (const packet of prefix) {
        if (!active) return false;
        await writer.write(packet);
      }
      prefix = [];
      const frame = paused;
      if (!active || !frame) return false;
      await writer.write(frame.packet);
      if (!active) return false;
      paused = undefined;
      ack(frame);
      arm();
      return true;
    } catch {
      await stop('failed', 'write');
      return false;
    } finally { loading = false; }
  }
  async function resumeWithUserFile() {
    if (!active || !paused || loading || writer || !isSecureContext || typeof window.showSaveFilePicker !== 'function') return false;
    // Call this directly from the confirmation click, if available.
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: 'scarp-result.txt' });
      return await resumeWithHandle(handle);
    } catch {
      return false; // picker cancellation leaves the same execution paused
    }
  }
  if (typeof WebAssembly.Suspending !== 'function' || typeof WebAssembly.promising !== 'function') {
    void stop('failed', 'unsupported');
    return { result };
  }
  releaseSlot = claimCompilerWorker(() => { if (!committing) void stop('cancelled', 'superseded'); });
  try { worker = new Worker(new URL('./managed-js-pi-worker.mjs', import.meta.url), { type: 'module' }); }
  catch { void stop('failed', 'worker unavailable'); return { result }; }
  worker.onerror = () => { void stop('failed', 'worker'); };
  worker.onmessageerror = () => { void stop('failed', 'protocol'); };
  worker.onmessage = async ({data: message}) => {
    if (!active) return;
    if (message?.id !== id || message.version !== 1) { await stop('failed', 'protocol'); return; }
    if (message.kind === 'failed') {
      await stop('failed', message.reason, { diagnostic: message.diagnostic });
      return;
    }
    if (message.kind === 'started' && !started) { started = true; notify({ kind: 'started' }); return; }
    if (message.kind === 'frame' && started && !paused && message.seq === seq + 1 &&
        (message.channel === 0 || message.channel === 1) &&
        Number.isSafeInteger(message.statements) && message.statements >= 1 &&
        message.statements <= 1000000 - statements &&
        message.packet instanceof Uint8Array && message.packet.byteLength <= MAX_EVENT) {
      if (bytes + message.packet.byteLength > max) { await stop('failed', 'byte limit'); return; }
      let nextLines = lines;
      if (!writer) for (const byte of message.packet) if (byte === 10) nextLines++;
      if (writer) {
        try { await writer.write(message.packet); } catch { await stop('failed', 'write'); return; }
        ack(message);
      } else if (bytes + message.packet.byteLength > prefixCap || nextLines > 200 || prefix.length >= 256) {
        paused = message;
        clearTimeout(timer);
        notify({ kind: 'paused', bytes, events: seq, pending: message.packet.byteLength });
      } else {
        lines = nextLines;
        if (message.packet.byteLength) prefix.push(message.packet);
        ack(message);
      }
      return;
    }
    if (message.kind === 'complete' && started && !paused && !loading &&
        message.events === seq && message.statements === statements && message.bytes === bytes &&
        message.stdout === stdout && message.stderr === stderr) {
      await finish(); return;
    }
    await stop('failed', 'protocol');
  };
  arm();
  worker.postMessage({ id, source });
  return {
    result,
    resumeWithHandle,
    resumeWithUserFile,
    cancel: () => committing ? Promise.resolve() : stop('cancelled', null),
    displayOnly: () => paused ? stop('limited', 'preview limit', { prefix }) : Promise.resolve(),
  };
}
