/* global self, TextEncoder, TextDecoder, WebAssembly, fetch */
const ARTIFACT_SIZE = 7154280;
const ARTIFACT_SHA256 = 'ebf45cee0250a5ea1013d1a19c01a2305ba740f418cb18abf894d45ffea2060d';
async function checkedArtifact() {
  const response = await fetch(import.meta.env.BASE_URL + 'compiler/scarp-managed-proof.wasm');
  if (!response.ok || !response.body) throw Error('managed WASM unavailable');
  const reader = response.body.getReader();
  const artifact = new Uint8Array(ARTIFACT_SIZE);
  let offset = 0;
  try {
    for (;;) {
      const frame = await reader.read();
      if (frame.done) break;
      if (frame.value.byteLength > ARTIFACT_SIZE - offset) throw Error('managed WASM size');
      artifact.set(frame.value, offset);
      offset += frame.value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (offset !== ARTIFACT_SIZE) throw Error('managed WASM size');
  const hash = new Uint8Array(await self.crypto.subtle.digest('SHA-256', artifact));
  if (Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('') !== ARTIFACT_SHA256) {
    throw Error('managed WASM identity');
  }
  return artifact;
}
const MAX_EVENT = 64 * 1024;
const BATCH_BYTES = 32 * 1024;
let id, awaiting, started = false, seq = 0, statements = 0, bytes = 0, stdout = 0, stderr = 0, stopped = false;
let batchEnabled = false, batchSize = 0, batchStatements = 0, batchChannel = 0;
const batch = new Uint8Array(BATCH_BYTES);
const send = (event, transfer = []) => self.postMessage({ id, version: 1, ...event }, transfer);
async function sendFrame(channel, packet, count) {
  const length = packet.byteLength;
  const nextSeq = seq + 1;
  const accepted = new Promise(resolve => { awaiting = { seq: nextSeq, resolve }; });
  send({ kind: 'frame', seq: nextSeq, channel, packet, statements: count }, [packet.buffer]);
  const reject = await accepted;
  if (reject === 0) {
    seq++;
    statements += count;
    bytes += length;
    if (channel === 0) stdout += length;
    else stderr += length;
  }
  return reject;
}
function flushBatch() {
  if (!batchStatements) return 0;
  const packet = batch.slice(0, batchSize);
  const count = batchStatements;
  batchSize = 0;
  batchStatements = 0;
  return sendFrame(batchChannel, packet, count);
}
self.onmessage = async ({data}) => {
  if (started) {
    if (data?.id !== id || !awaiting || data.seq !== awaiting.seq) return;
    const current = awaiting;
    awaiting = undefined;
    stopped = data.kind !== 'ack';
    if (!stopped && data.batch === true) batchEnabled = true;
    current.resolve(stopped ? 1 : 0);
    return;
  }
  started = true;
  id = data?.id;
  if (typeof id !== 'string' || typeof data.source !== 'string') return;
  if (typeof WebAssembly.Suspending !== 'function' || typeof WebAssembly.promising !== 'function') {
    send({ kind: 'failed', reason: 'unsupported' });
    return;
  }
  let diagnostic;
  try {
    const input = new TextEncoder().encode(data.source);
    if (input.length > 32768) throw Error('source limit');
    let wasm;
    const imports = {
      source_byte: index => input[index >>> 0] ?? 0,
      write_statement: new WebAssembly.Suspending((channel, ptr, rawLength) => {
        const length = rawLength >>> 0;
        if (stopped || awaiting || length > MAX_EVENT || (channel !== 0 && channel !== 1)) return 1;
        const frame = () => new Uint8Array(wasm.memory.buffer, ptr >>> 0, length);
        if (!batchEnabled) return sendFrame(channel, frame().slice(), 1);
        const enqueue = () => {
          if (length > BATCH_BYTES) return sendFrame(channel, frame().slice(), 1);
          batchChannel = channel;
          batch.set(frame(), batchSize);
          batchSize += length;
          batchStatements++;
          return 0;
        };
        // Batching starts only after the user has selected a destination.
        // Preserve channel order, never split UTF-8 or a managed statement.
        if (batchStatements && (batchChannel !== channel || batchSize + length > BATCH_BYTES)) {
          return Promise.resolve(flushBatch()).then(code => code || enqueue());
        }
        return enqueue();
      }),
      report_error(ptr, n) {
        diagnostic = new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, ptr >>> 0, Math.min(n >>> 0, 1024)));
      },
    };
    const module = await WebAssembly.instantiate(await checkedArtifact(), { ioms: imports });
    wasm = module.instance.exports;
    if (wasm.ioms_version?.() !== 1 || !(wasm.memory instanceof WebAssembly.Memory)) throw Error('unsupported ABI');
    send({ kind: 'started' });
    const status = await WebAssembly.promising(wasm.run_managed_source)(input.length);
    const drained = status === 0 && !stopped && await flushBatch() === 0;
    send(drained
      ? { kind: 'complete', bytes, stdout, stderr, events: seq, statements }
      : { kind: 'failed', reason: 'execution', bytes, events: seq, diagnostic });
  } catch {
    send({ kind: 'failed', reason: 'unsupported or failed proof engine', diagnostic });
  }
};
