import { describe, expect, it } from 'vitest';
import { makeWorkspaceShareUrl, MAX_SHARE_URL_CHARS, readSharedWorkspace } from '../src/share-workspace';
import type { Workspace } from '../src/workspace';

const project: Workspace = {
  entry: 'main.srp',
  files: {
    'main.srp': 'import "lib/math.srp" as math; print(math.twice(21));',
    'lib/math.srp': 'pub pure funcra twice(n: integer) -> integer { return n * 2; }',
  },
};

describe('project sharing without a server', () => {
  it('keeps legacy #code= links working for short single files, including UTF-8', () => {
    const source = 'print("नमस्ते 😀");';
    const url = makeWorkspaceShareUrl('https://example.test', '/scarp-playground/', {
      entry: 'main.srp', files: { 'main.srp': source },
    }, 'main.srp');
    expect(url).toContain('#code=');
    expect(readSharedWorkspace(new URL(url!).hash)).toEqual({
      workspace: { entry: 'main.srp', files: { 'main.srp': source } },
      activeFile: 'main.srp',
    });
  });

  it('round-trips modules, entrypoint, active tab and Unicode deterministically', () => {
    const withUnicode: Workspace = {
      ...project, files: { ...project.files, 'messages.srp': 'print("नमस्ते 😀");' },
    };
    const make = (workspace: Workspace) =>
      makeWorkspaceShareUrl('https://example.test', '/scarp-playground/', workspace, 'messages.srp');
    const url = make(withUnicode);
    expect(url).toContain('#project=');
    expect(url).toBe(make({
      ...withUnicode, files: Object.fromEntries(Object.entries(withUnicode.files).reverse()),
    }));
    expect(readSharedWorkspace(new URL(url!).hash)).toEqual({
      workspace: withUnicode, activeFile: 'messages.srp',
    });
  });

  it('preserves non-default file names, even for a one-file project', () => {
    const workspace: Workspace = { entry: 'src/start.srp', files: { 'src/start.srp': 'print(7);' } };
    const url = makeWorkspaceShareUrl('https://example.test', '/', workspace, 'src/start.srp');
    expect(url).toContain('#project=');
    expect(readSharedWorkspace(new URL(url!).hash)).toEqual({
      workspace, activeFile: 'src/start.srp',
    });
  });

  it('rejects malformed, unsupported, unsafe or excessive fragments', () => {
    expect(readSharedWorkspace('#project=%ZZ')).toBeNull();
    expect(readSharedWorkspace('#project=' + encodeURIComponent('{'))).toBeNull();
    expect(readSharedWorkspace('#unknown=anything')).toBeNull();
    expect(readSharedWorkspace('#project=' + 'x'.repeat(MAX_SHARE_URL_CHARS))).toBeNull();
    const malformed = {
      format: 'scarp-playground-workspace', version: 1,
      workspace: { entry: '../bad.srp', files: { '../bad.srp': 'print(1);' } },
    };
    expect(readSharedWorkspace('#project=' + encodeURIComponent(JSON.stringify(malformed)))).toBeNull();
    expect(readSharedWorkspace('#project=' + encodeURIComponent(JSON.stringify({
      ...malformed, version: 999,
    })))).toBeNull();
  });

  it('rejects oversized links and suggests portable export instead', () => {
    const tooLong: Workspace = {
      entry: 'main.srp', files: { 'main.srp': 'x'.repeat(10_000) },
    };
    expect(makeWorkspaceShareUrl('https://example.test', '/', tooLong, 'main.srp')).toBeNull();
    expect(makeWorkspaceShareUrl('https://example.test', '/', {
      entry: 'main.srp', files: { 'main.srp': 'x'.repeat(65 * 1024) },
    }, 'main.srp')).toBeNull();
  });
});

describe('compact source-only sharing', () => {
  const root = 'https://example.test';
  const path = '/playground/';
  const activeFile = 'lib/math.srp';
  const unicodeProject: Workspace = {
    ...project,
    files: {
      ...project.files,
      'main.srp': project.files['main.srp'] + '\n// ' + 'नमस्ते 🌏'.repeat(220),
    },
  };
  const compact = (text: string) =>
    '#project-b64=' + Buffer.from(text, 'utf8').toString('base64url');
  const body = (workspace: Workspace) => JSON.stringify({
    format: 'scarp-playground-workspace', version: 1, workspace, activeFile,
  });

  it('falls back to compact UTF-8 only when the percent-encoded URL would exceed the limit', () => {
    const oldUrl = root + path + '#project=' + encodeURIComponent(body(unicodeProject));
    expect(oldUrl.length).toBeGreaterThan(MAX_SHARE_URL_CHARS);
    const url = makeWorkspaceShareUrl(root, path, unicodeProject, activeFile)!;
    expect(url.length).toBeLessThanOrEqual(MAX_SHARE_URL_CHARS);
    expect(new URL(url).hash).toMatch(/^#project-b64=[A-Za-z0-9_-]+$/);
    expect(readSharedWorkspace(new URL(url).hash)).toEqual({ workspace: unicodeProject, activeFile });
    expect(makeWorkspaceShareUrl(root, path, {
      ...unicodeProject,
      files: Object.fromEntries(Object.entries(unicodeProject.files).reverse()),
    }, activeFile)).toBe(url);
  });

  it('accepts a compact URL exactly at the full-length limit and rejects one more character', () => {
    const url = makeWorkspaceShareUrl(root, path, unicodeProject, activeFile)!;
    const atLimit = path + 'x'.repeat(MAX_SHARE_URL_CHARS - url.length);
    const exact = makeWorkspaceShareUrl(root, atLimit, unicodeProject, activeFile);
    expect(exact?.length).toBe(MAX_SHARE_URL_CHARS);
    expect(new URL(exact!).hash).toBe(new URL(url).hash);
    expect(makeWorkspaceShareUrl(root, atLimit + 'x', unicodeProject, activeFile)).toBeNull();
  });

  it('rejects oversized, malformed and noncanonical fragments and invalid UTF-8', () => {
    const valid = compact(body(project));
    expect(readSharedWorkspace(valid)).toEqual({ workspace: project, activeFile });
    for (const hash of [
      valid + '=', valid + '\n', valid.replace('=', '=%'),
      '#project-b64=A', '#project-b64=AB', '#project-b64=@@@@',
      '#project-b64=_w', '#project-b64=' + 'x'.repeat(MAX_SHARE_URL_CHARS),
      compact('\ufeff' + body(project)), compact('{'),
    ]) expect(readSharedWorkspace(hash)).toBeNull();
    // Changing only unused trailing bits keeps the decoded bytes identical
    // under permissive decoders, but must not be accepted as a second spelling.
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    let paddedJson = body(project) + ' ';
    while (Buffer.byteLength(paddedJson) % 3 === 0) paddedJson += ' ';
    const canonical = compact(paddedJson);
    expect(readSharedWorkspace(canonical)).not.toBeNull();
    const noncanonical = canonical.slice(0, -1) + alphabet[alphabet.indexOf(canonical.at(-1)!) + 1];
    expect(Buffer.from(noncanonical.split('=')[1], 'base64url')).toEqual(Buffer.from(paddedJson));
    expect(readSharedWorkspace(noncanonical)).toBeNull();
  });

  it('keeps portable validation on the compact decoding path', () => {
    expect(readSharedWorkspace(compact(body(project).replace('"version":1', '"version":2')))).toBeNull();
    expect(readSharedWorkspace(compact(body({
      entry: '../escape.srp', files: { '../escape.srp': 'print(1);' },
    })))).toBeNull();
    expect(readSharedWorkspace(compact(body({
      ...project, files: { ...project.files, 'main.srp': '\ud800' },
    })))).toBeNull();
  });
});
