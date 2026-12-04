import { describe, expect, it } from 'vitest';
import {
  validatedCompilerWorkerRequest, rejectedCompilerWorkerRequest,
} from '../src/runner/request';

const workspace = {
  entry: 'main.srp',
  files: { 'main.srp': 'print("hello");', 'lib/math.srp': 'pub bind answer = 42;' },
};

describe('compiler Worker request boundary', () => {
  it('accepts only the exact valid Run, Check, Verify and navigation request shapes', () => {
    for (const mode of ['run', 'check', 'verify']) {
      const data = { id: 1, workspace, mode };
      expect(validatedCompilerWorkerRequest(data)).toEqual(data);
    }
    expect(validatedCompilerWorkerRequest({
      id: 1, workspace, mode: 'run', stdin: 'नमस्ते\n',
    })).not.toBeNull();
    for (const allowPrompts of [false, true]) {
      expect(validatedCompilerWorkerRequest({
        id: 1, workspace, mode: 'run', stdin: 'true\n', allowPrompts,
      })).not.toBeNull();
    }
    for (const mode of ['definition', 'references']) {
      const data = { id: 1, workspace, mode, path: 'main.srp', offset: 4 };
      expect(validatedCompilerWorkerRequest(data)).toEqual(data);
    }
    const rename = {
      id: 1, workspace, mode: 'rename', path: 'lib/math.srp',
      offset: 9, new_name: 'new_answer',
    };
    expect(validatedCompilerWorkerRequest(rename)).toEqual(rename);
  });


  it('projects every mode onto a fresh source-only workspace before serialization', () => {
    const pollutedWorkspace = {
      ...workspace, stdin: 'hidden input', allowPrompts: true, new_name: 'hidden',
      extra: { payload: 'not compiler data' },
    };
    const requests = [
      { id: 1, mode: 'run', stdin: 'explicit input', allowPrompts: true },
      { id: 1, mode: 'check' },
      { id: 1, mode: 'verify' },
      { id: 1, mode: 'definition', path: 'main.srp', offset: 0 },
      { id: 1, mode: 'references', path: 'main.srp', offset: 0 },
      { id: 1, mode: 'rename', path: 'main.srp', offset: 0, new_name: 'valid' },
    ];
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    for (const fields of requests) {
      const decoded = validatedCompilerWorkerRequest({
        ...fields, workspace: { ...pollutedWorkspace, cyclic }, unrelated: cyclic,
      });
      expect(decoded).toEqual({ ...fields, workspace });
      expect(decoded?.workspace).not.toBe(pollutedWorkspace);
      expect(decoded?.workspace.files).not.toBe(workspace.files);
      expect(() => JSON.stringify(decoded)).not.toThrow();
    }
  });

  it('does not infer Run prompt capabilities or input from extra workspace keys', () => {
    const decoded = validatedCompilerWorkerRequest({
      id: 1, mode: 'run',
      workspace: { ...workspace, stdin: 'hidden', allowPrompts: true },
    });
    expect(decoded).toEqual({ id: 1, mode: 'run', workspace });
  });

  it('rejects unknown operation modes rather than falling back to program execution', () => {
    const malicious = { id: 1, workspace, mode: 'unknown', stdin: 'hello' };
    expect(validatedCompilerWorkerRequest(malicious)).toBeNull();
    expect(rejectedCompilerWorkerRequest(malicious)).toEqual({
      id: 1, result: {
        ok: false, stdout: '', stderr: '',
        error: 'Invalid Scarp compiler worker request.',
      },
    });
  });

  it('rejects malformed Unicode input, workspace and navigation envelopes before WASM', () => {
    const invalid: unknown[] = [
      null, {}, { id: 2, workspace, mode: 'run' },
      { id: 1, workspace: null, mode: 'run' },
      { id: 1, workspace: { entry: 'main.srp', files: { 'main.srp': 42 } }, mode: 'run' },
      { id: 1, workspace, mode: 'run', stdin: 42 },
      { id: 1, workspace, mode: 'run', allowPrompts: null },
      { id: 1, workspace, mode: 'run', allowPrompts: 'true' },
      { id: 1, workspace, mode: 'run', allowPrompts: 1 },
      { id: 1, workspace, mode: 'check', allowPrompts: true },
      { id: 1, workspace, mode: 'verify', allowPrompts: false },
      { id: 1, workspace, mode: 'definition', path: 'main.srp',
        offset: 1, allowPrompts: true },
      { id: 1, workspace, mode: 'references', path: 'main.srp',
        offset: 1, allowPrompts: false },
      { id: 1, workspace, mode: 'run', stdin: '😀'.repeat(5000) },
      { id: 1, workspace, mode: 'check', stdin: '' },
      { id: 1, workspace, mode: 'verify', stdin: 'leak' },
      { id: 1, workspace, mode: 'definition', path: '../../main.srp', offset: 1 },
      { id: 1, workspace, mode: 'definition', path: 'main.srp', offset: -1 },
      { id: 1, workspace, mode: 'references', path: 'main.srp', offset: 2.5 },
      { id: 1, workspace, mode: 'references', path: 'main.srp', offset: 100000 },
      { id: 1, workspace, mode: 'definition', path: 'absent.srp', offset: 0 },
      { id: 1, workspace, mode: 'rename', path: 'main.srp', offset: 2, new_name: 'a.b' },
      { id: 1, workspace, mode: 'rename', path: 'main.srp', offset: 2,
        new_name: 'valid_name', allowPrompts: true },
      { id: 1, workspace, mode: 'rename', path: 'main.srp', offset: 2,
        new_name: 'valid_name', stdin: 'malicious' },
      { id: 1, workspace, mode: 'rename', path: 'main.srp', offset: 2, new_name: '' },
      { id: 1, workspace, mode: 'references', path: 'main.srp', offset: 2, stdin: 'unexpected' },
    ];
    for (const request of invalid) {
      expect(validatedCompilerWorkerRequest(request)).toBeNull();
    }
  });

  it('returns a shape-correct rejection for each navigation action', () => {
    for (const mode of ['definition', 'references', 'rename'] as const) {
      const reply = rejectedCompilerWorkerRequest({ id: 1, mode, workspace: {} });
      expect(reply).toMatchObject({
        id: 1,
        [mode === 'definition' ? 'definition' : mode === 'references' ? 'references' : 'rename']:
          { ok: false, error: expect.stringMatching(/Invalid Scarp compiler worker request/) },
      });
    }
    expect(rejectedCompilerWorkerRequest({ id: 2, mode: 'run' })).toBeNull();
    expect(rejectedCompilerWorkerRequest(null)).toBeNull();
  });

  it('rejects renames outside the actual source byte range', () => {
    const utf8 = { entry: 'main.srp', files: { 'main.srp': 'print("😀");' } };
    const byteLen = new TextEncoder().encode(utf8.files['main.srp']).byteLength;
    expect(validatedCompilerWorkerRequest({
      id: 1, workspace: utf8, mode: 'rename', path: 'main.srp',
      offset: byteLen, new_name: 'valid',
    })).toBeNull();
    expect(validatedCompilerWorkerRequest({
      id: 1, workspace: utf8, mode: 'definition', path: 'main.srp',
      offset: byteLen,
    })).not.toBeNull();
  });
});


describe('UTF-8 scalar boundary enforcement for forged navigation requests', () => {
  const source = 'bind alpha = "😀";\nprint("हिंदी");\n';
  const unicodeWorkspace = {
    entry: 'main.srp',
    files: { 'main.srp': source },
  };
  const bytes = new TextEncoder().encode(source);
  const request = (mode: 'definition' | 'references' | 'rename', offset: number) => ({
    id: 1, workspace: unicodeWorkspace, mode, path: 'main.srp', offset,
    ...(mode === 'rename' ? { new_name: 'safe_name' } : {}),
  });

  it('rejects every continuation byte for each navigation operation', () => {
    const forbidden: number[] = [];
    for (let index = 0; index < bytes.length; index++) {
      if ((bytes[index] & 0xc0) === 0x80) forbidden.push(index);
    }
    expect(forbidden.length).toBeGreaterThan(6);
    for (const offset of forbidden) {
      for (const mode of ['definition', 'references', 'rename'] as const) {
        expect(validatedCompilerWorkerRequest(request(mode, offset))).toBeNull();
      }
    }
  });

  it('accepts valid byte boundaries on both sides of an emoji', () => {
    const start = bytes.indexOf(0xf0);
    expect(start).toBeGreaterThan(0);
    for (const mode of ['definition', 'references', 'rename'] as const) {
      expect(validatedCompilerWorkerRequest(request(mode, start))).not.toBeNull();
      expect(validatedCompilerWorkerRequest(request(mode, start + 4))).not.toBeNull();
    }
  });

  it('accepts boundaries for Devanagari multibyte characters', () => {
    const firstHindi = source.indexOf('ह');
    const offset = new TextEncoder().encode(source.slice(0, firstHindi)).byteLength;
    const afterHindi = offset + new TextEncoder().encode('ह').byteLength;
    expect(bytes[afterHindi - 1] & 0xc0).toBe(0x80);
    for (const mode of ['definition', 'references', 'rename'] as const) {
      expect(validatedCompilerWorkerRequest(request(mode, offset))).not.toBeNull();
      expect(validatedCompilerWorkerRequest(request(mode, afterHindi))).not.toBeNull();
    }
  });

  it('keeps Definition and References allowed at EOF but never Rename', () => {
    for (const mode of ['definition', 'references'] as const) {
      expect(validatedCompilerWorkerRequest(request(mode, bytes.length))).not.toBeNull();
    }
    expect(validatedCompilerWorkerRequest(request('rename', bytes.length))).toBeNull();
  });

  it('rejects nonintegers and offsets beyond the source byte range', () => {
    for (const offset of [-1, 1.1, Number.NaN, Number.POSITIVE_INFINITY, bytes.length + 1]) {
      for (const mode of ['definition', 'references', 'rename'] as const) {
        expect(validatedCompilerWorkerRequest(request(mode, offset))).toBeNull();
      }
    }
  });

  it('does not block ordinary ASCII navigation around multibyte expressions', () => {
    const suffix = 'print(';
    const index = source.indexOf(suffix);
    const offset = new TextEncoder().encode(source.slice(0, index)).byteLength;
    expect(validatedCompilerWorkerRequest(request('definition', offset))).not.toBeNull();
    expect(validatedCompilerWorkerRequest(request('references', offset))).not.toBeNull();
  });

  it('returns operation-specific rejection envelopes without any source contents', () => {
    const invalidOffset = bytes.indexOf(0xf0) + 1;
    for (const mode of ['definition', 'references', 'rename'] as const) {
      const decoded = validatedCompilerWorkerRequest(request(mode, invalidOffset));
      expect(decoded).toBeNull();
      const rejected = rejectedCompilerWorkerRequest(request(mode, invalidOffset));
      const field = mode;
      expect(rejected).toEqual({
        id: 1, [field]: { ok: false, error: 'Invalid Scarp compiler worker request.' },
      });
      expect(JSON.stringify(rejected)).not.toContain('हिंदी');
    }
  });

  it('never mutates a caller-provided workspace or source buffer', () => {
    const snapshot = JSON.stringify(unicodeWorkspace);
    for (const mode of ['definition', 'references', 'rename'] as const) {
      expect(validatedCompilerWorkerRequest(request(mode, bytes.indexOf(0xf0) + 2))).toBeNull();
    }
    expect(JSON.stringify(unicodeWorkspace)).toBe(snapshot);
  });
});

describe('forged compiler worker UTF-8 offsets', () => {
  it('rejects mid-scalar navigation and rename, preserving EOF rules', () => {
    const unicode = { entry: 'main.srp', files: { 'main.srp': 'a😀bé' } };
    for (const mode of ['definition', 'references', 'rename'] as const) {
      for (const offset of [2, 3, 4, 7]) {
        expect(validatedCompilerWorkerRequest({
          id: 1, workspace: unicode, mode, path: 'main.srp', offset,
          ...(mode === 'rename' ? { new_name: 'safe' } : {}),
        })).toBeNull();
      }
    }
    expect(validatedCompilerWorkerRequest({
      id: 1, workspace: unicode, mode: 'rename',
      path: 'main.srp', offset: 8, new_name: 'safe',
    })).toBeNull();
    for (const mode of ['definition', 'references'] as const) {
      expect(validatedCompilerWorkerRequest({
        id: 1, workspace: unicode, mode, path: 'main.srp', offset: 8,
      })).not.toBeNull();
    }
  });
});
