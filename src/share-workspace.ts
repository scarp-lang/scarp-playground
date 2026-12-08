import { makeShareUrl, sourceFromHash, validateWorkspace, type Workspace } from './workspace';
import { parsePortableWorkspace, serializePortableWorkspace, type PortableWorkspace } from './portable-workspace';

// Keep complete share links small enough for common browsers, messengers and
// QR/link handling. Larger projects must use Export project instead.
export const MAX_SHARE_URL_CHARS = 8_192;
const PROJECT_PREFIX = '#project=';
const COMPACT_PROJECT_PREFIX = '#project-b64=';

function encodeCompact(bytes: Uint8Array): string {
  // The caller bounds the payload to about 6 KiB, so no unbounded spread
  // or large temporary base64 allocation is needed.
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeCompact(payload: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(payload) || payload.length % 4 === 1) return null;
  const raw = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(raw, (byte) => byte.charCodeAt(0));
  // Reject nonzero unused bits and alternate spellings. Do not repair
  // invalid UTF-8 or silently remove a UTF-8 BOM before portable validation.
  if (encodeCompact(bytes) !== payload) return null;
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
}

/** Read legacy snippet links and complete projects without running any code. */
export function readSharedWorkspace(hash: string): PortableWorkspace | null {
  if (hash.startsWith('#code=')) {
    const source = sourceFromHash(hash);
    if (source === null) return null;
    return { workspace: { entry: 'main.srp', files: { 'main.srp': source } }, activeFile: 'main.srp' };
  }
  if (hash.length > MAX_SHARE_URL_CHARS) return null;
  try {
    // The portable decoder validates the version, entry, filenames, type and
    // byte budgets before the decoded sources can enter the editor.
    if (hash.startsWith(PROJECT_PREFIX)) {
      return parsePortableWorkspace(decodeURIComponent(hash.slice(PROJECT_PREFIX.length)));
    }
    if (hash.startsWith(COMPACT_PROJECT_PREFIX)) {
      const json = decodeCompact(hash.slice(COMPACT_PROJECT_PREFIX.length));
      return json === null ? null : parsePortableWorkspace(json);
    }
    return null;
  } catch {
    return null;
  }
}

/** Create a private-to-the-link, source-only URL; never upload the project. */
export function makeWorkspaceShareUrl(
  origin: string,
  pathname: string,
  workspace: Workspace,
  activeFile: string,
): string | null {
  if (validateWorkspace(workspace)) return null;

  // Existing #code= links are still generated for short default one-file
  // snippets, preserving the established link format.
  if (
    workspace.entry === 'main.srp' &&
    activeFile === 'main.srp' &&
    Object.keys(workspace.files).length === 1
  ) {
    const legacyUrl = makeShareUrl(origin, pathname, workspace.files['main.srp']);
    if (legacyUrl && legacyUrl.length <= MAX_SHARE_URL_CHARS) return legacyUrl;
  }

  // Reuse exactly the audited portable project schema rather than inventing a
  // second JSON format. Export ends in one newline, which URLs do not need.
  const json = serializePortableWorkspace(workspace, activeFile);
  if (json === null) return null;
  const base = origin + pathname;
  const payload = json.slice(0, -1);
  // ASCII characters are the cheapest possible representation (one byte and
  // one URL character), so the plain length is a safe early lower bound.
  if (base.length + PROJECT_PREFIX.length + payload.length > MAX_SHARE_URL_CHARS) return null;
  const url = base + PROJECT_PREFIX + encodeURIComponent(payload);
  if (url.length <= MAX_SHARE_URL_CHARS) return url;

  // Prefer the old interoperable fragment; compact UTF-8 avoids turning each
  // Unicode byte into three percent-encoded characters when that won't fit.
  const bytes = new TextEncoder().encode(payload);
  if (base.length + COMPACT_PROJECT_PREFIX.length + Math.ceil(bytes.length * 4 / 3) >
      MAX_SHARE_URL_CHARS) return null;
  return base + COMPACT_PROJECT_PREFIX + encodeCompact(bytes);
}
