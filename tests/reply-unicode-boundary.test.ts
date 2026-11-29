import { describe, expect, it } from 'vitest';
import {
  decodeCompilerReply, decodeWorkerResult, decodeSilentResult,
  MAX_DIAGNOSTIC_BYTES, MAX_OUTPUT_BYTES,
} from '../src/runner/protocol';
import { decodeOutlineReply, locateOutline, validatedOutlineResult } from '../src/navigation/outline-protocol';
import { decodeReferencesReply, validatedReferencesResult } from '../src/navigation/references';
import { decodeInspectionReply, validatedInspectionResult, MAX_INSPECTION_TEXT_BYTES } from '../src/navigation/inspection-protocol';

const malformed = ['\uD800', '\uDBFF', '\uDC00', '\uDFFF', 'a\uD800b', '\uD800\uD800', '\uDC00\uD800'];
const goodUnicode = ['😀', 'नमस्ते', 'e\u0301', '\uFFFD', '\uFEFF', '\u0000'];
const success = { ok: true, stdout: '', stderr: '' };
const failure = { ok: false, stdout: '', stderr: '', error: 'compiler error' };
const location = { path: 'main.srp', start: { line: 1, column: 1 }, end: { line: 1, column: 2 }, span: [0, 1] };
const diagnostic = {
  schema_version: 1, severity: 'error', code: 'E0089', message: 'Invalid tensor index',
  span_encoding: 'utf-8-bytes', column_encoding: 'unicode-scalar', position_base: 1,
  primary: location, help: null, related: [{ message: 'related', location }],
};

function rejects(value: unknown) {
  for (const result of [decodeWorkerResult(value), decodeCompilerReply(JSON.stringify(value))]) {
    expect(result).toMatchObject({ ok: false, stdout: '', stderr: '' });
    expect(result.error).toContain('Invalid or oversized response');
    expect(result.diagnostic).toBeUndefined();
  }
}

const reference = {
  ok: true, symbol: { name: 'example', kind: 'binding' }, declaration: null,
  references: [{ path: 'main.srp', start: location.start, end: location.end, kind: 'read' }],
  truncated: false,
};

describe('exact UTF-8 compiler response boundaries', () => {
  it.each(malformed)('rejects malformed surrogate sequences in both output streams (%j)', text => {
    rejects({ ...success, stdout: text });
    rejects({ ...success, stderr: text });
  });

  it('rejects a surrogate pair split across the two streams', () => {
    rejects({ ...success, stdout: '\uD83D', stderr: '\uDE00' });
  });

  it.each(goodUnicode)('retains valid Unicode exactly (%j)', text => {
    const value = { ...success, stdout: text, stderr: text };
    expect(decodeWorkerResult(value)).toEqual(value);
    expect(decodeCompilerReply(JSON.stringify(value))).toEqual(value);
  });

  it('counts the combined UTF-8 output exactly and allows a zero-byte remainder', () => {
    const stdout = '😀'.repeat(MAX_OUTPUT_BYTES / 4 - 1);
    for (const stderr of ['😀', 'abcd', 'éé', 'हa']) {
      const value = { ...success, stdout, stderr };
      expect(decodeWorkerResult(value)).toEqual(value);
      rejects({ ...value, stderr: stderr + 'a' });
    }
    const full = { ...success, stdout: 'a'.repeat(MAX_OUTPUT_BYTES) };
    expect(decodeWorkerResult(full)).toEqual(full);
    rejects({ ...full, stderr: 'a' });
  });

  it.each(malformed)('rejects malformed text at every diagnostic depth (%j)', text => {
    rejects({ ...failure, error: text });
    for (const bad of [
      { ...diagnostic, code: text }, { ...diagnostic, message: text }, { ...diagnostic, help: text },
      { ...diagnostic, primary: { ...location, path: text } },
      { ...diagnostic, related: [{ message: text, location: null }] },
      { ...diagnostic, related: [{ message: 'related', location: { ...location, path: text } }] },
    ]) {
      const value = { ...failure, diagnostic: bad };
      rejects(value);
      expect(decodeSilentResult(value).error).toContain('Invalid or oversized response');
    }
  });

  it('keeps the exact valid UTF-8 diagnostic message ceiling', () => {
    const message = '😀'.repeat(MAX_DIAGNOSTIC_BYTES / 4);
    const value = { ...failure, diagnostic: { ...diagnostic, message } };
    expect(decodeWorkerResult(value)).toEqual(value);
    rejects({ ...value, diagnostic: { ...value.diagnostic, message: message + 'x' } });
  });

  it('does not project sparse, missing, or reversed byte spans', () => {
    const sparse = Array<number>(2);
    const one = Array<number>(2); one[1] = 1;
    for (const span of [sparse, one, [0, undefined], [2, 1], [-1, 1], [0, 0.5], [0, Infinity]]) {
      rejects({ ...failure, diagnostic: { ...diagnostic, primary: { ...location, span } } });
      rejects({ ...failure, diagnostic: { ...diagnostic, related: [{ message: 'note', location: { ...location, span } }] } });
    }
  });

  it('rejects reversed ranges but permits zero-width and multiline locations', () => {
    for (const end of [{ line: 0, column: 1 }, { line: 1, column: 1 }]) {
      const reversed = { ...location, start: { line: 1, column: 2 }, end };
      rejects({ ...failure, diagnostic: { ...diagnostic, primary: reversed } });
    }
    for (const end of [location.start, { line: 2, column: 1 }]) {
      const value = { ...failure, diagnostic: { ...diagnostic, primary: { ...location, end } } };
      expect(decodeWorkerResult(value)).toEqual(value);
    }
  });
});

describe('Unicode-aware compiler navigation responses', () => {
  it.each(malformed)('rejects malformed outline errors (%j)', text => {
    const value = { ok: false, error: text };
    expect(validatedOutlineResult(value)).toEqual({ ok: false, error: 'Invalid or oversized source outline response.' });
    expect(decodeOutlineReply(JSON.stringify(value))).toEqual(validatedOutlineResult(value));
  });

  it('rejects invalid source before outline coordinate projection', () => {
    const outline = { ok: true, path: 'main.srp', entries: [], truncated: false } as const;
    for (const text of malformed) expect(locateOutline({ ...outline, entries: [] }, 'main.srp', text).ok).toBe(false);
    expect(locateOutline({ ...outline, entries: [] }, 'main.srp', '😀').ok).toBe(true);
  });

  it.each(malformed)('rejects malformed references metadata (%j)', text => {
    for (const value of [
      { ...reference, symbol: { ...reference.symbol, name: text } },
      { ...reference, symbol: { ...reference.symbol, kind: text } },
      { ...reference, references: [{ ...reference.references[0], kind: text }] },
    ]) {
      expect(validatedReferencesResult(value).ok).toBe(false);
      expect(decodeReferencesReply(JSON.stringify(value)).ok).toBe(false);
    }
  });

  it('enforces byte rather than code-unit ceilings in reference metadata', () => {
    const value = { ...reference, symbol: { name: '😀'.repeat(64), kind: 'é'.repeat(16) } };
    expect(validatedReferencesResult(value)).toEqual(value);
    expect(validatedReferencesResult({ ...value, symbol: { ...value.symbol, name: value.symbol.name + 'x' } }).ok).toBe(false);
    expect(validatedReferencesResult({ ...value, symbol: { ...value.symbol, kind: value.symbol.kind + 'x' } }).ok).toBe(false);
    expect(validatedReferencesResult({ ...value, references: [{ ...value.references[0], kind: '😀'.repeat(9) }] }).ok).toBe(false);
  });
});

function inventory(symbols: unknown[]) {
  return { schema_version: 5, entry: 0, constant_dependencies: [], modules: [
    { id: 0, path: 'main.srp', imports: [], dependencies: [], dependents: [], symbols },
  ] };
}
const symbol = { name: 'value', public: true, span: [0, 5] };

describe('inspection metadata scalar and cumulative payload guards', () => {
  it.each(malformed)('rejects non-scalar text throughout inspection types (%j)', text => {
    const fn = { ...symbol, kind: 'function', pure: true, result: 'integer', parameters: [], type_parameters: [] };
    for (const bad of [
      { ...symbol, kind: 'constant', type: text },
      { ...symbol, kind: 'record', fields: [{ name: 'field', type: text }] },
      { ...symbol, kind: 'variant', cases: [{ name: 'Case', payload: text }] },
      { ...fn, result: text },
      { ...fn, parameters: [{ name: 'param', type: text, has_default: false, span: [0, 5] }] },
      { ...fn, type_parameters: [{ name: 'T', constraint: text, span: [0, 1] }] },
    ]) {
      const metadata = inventory([bad]);
      expect(validatedInspectionResult({ ok: true, inventory: metadata }).ok).toBe(false);
      expect(decodeInspectionReply(JSON.stringify({ ok: true, inspection: metadata })).ok).toBe(false);
    }
  });

  it('caps cumulative type text even when each field satisfies its own limit', () => {
    const fields = Array.from({ length: MAX_INSPECTION_TEXT_BYTES / 2048 }, (_, i) => ({
      name: 'field' + i, type: '😀'.repeat(512),
    }));
    const record = { ...symbol, kind: 'record', fields };
    expect(validatedInspectionResult({ ok: true, inventory: inventory([record]) }).ok).toBe(true);
    const excess = { ...record, fields: [...fields, { name: 'extra', type: 'x' }] };
    expect(validatedInspectionResult({ ok: true, inventory: inventory([excess]) }).ok).toBe(false);
    // Each request starts a new budget; a rejected reply cannot poison it.
    expect(validatedInspectionResult({ ok: true, inventory: inventory([record]) }).ok).toBe(true);
  });

  it('shares the text budget across separate symbols and counts UTF-8 bytes', () => {
    const records = Array.from({ length: 2 }, (_, i) => ({
      ...symbol, name: 'record' + i, kind: 'record', fields: Array.from({ length: 128 }, (_, j) => ({
        name: 'field' + j, type: 'é'.repeat(1024),
      })),
    }));
    expect(validatedInspectionResult({ ok: true, inventory: inventory(records) }).ok).toBe(true);
    const extra = { ...symbol, name: 'extra', kind: 'constant', type: 'integer' };
    expect(validatedInspectionResult({ ok: true, inventory: inventory([...records, extra]) }).ok).toBe(false);
  });

  it('preserves valid shaped tensor signatures and nullable variant payloads', () => {
    const symbols = [
      { ...symbol, kind: 'constant', type: 'tensor<float, 2, 1>' },
      { ...symbol, name: 'choice', kind: 'variant', cases: [{ name: 'Empty', payload: null }, { name: 'Full', payload: 'u128' }] },
    ];
    const metadata = inventory(symbols);
    expect(validatedInspectionResult({ ok: true, inventory: metadata })).toEqual({ ok: true, inventory: metadata });
    expect(decodeInspectionReply(JSON.stringify({ ok: true, inspection: metadata }))).toEqual({ ok: true, inventory: metadata });
  });
});
