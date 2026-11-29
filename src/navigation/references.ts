import { validPath, validateWorkspace, type Workspace } from '../workspace';
import { isUtf8Text } from '../utf8';
import type { CompilerDiagnostic } from '../runner/types';
import { MAX_COMPILER_JSON_CHARS, decodeWorkerResult } from '../runner/protocol';
import { invokeCompilerWorker, type WorkerSessionErrors } from '../runner/worker-session';

export const MAX_REFERENCE_RESULTS = 120;

export type SourceRange = {
  path: string;
  start: { line: number; column: number };
  end: { line: number; column: number };
};
export type ReferenceSite = SourceRange & { kind: string };
export type ReferenceResult =
  | { ok: true; symbol: { name: string; kind: string } | null;
      declaration: SourceRange | null; references: ReferenceSite[]; truncated: boolean }
  | { ok: false; error: string; diagnostic?: CompilerDiagnostic | null };

const failure = (message: string): ReferenceResult => ({ ok: false, error: message });
const invalid = () => failure('Invalid or oversized Find References response from the Scarp compiler.');
const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const pos = (v: unknown) => record(v) &&
  Number.isSafeInteger(v.line) && Number(v.line) >= 1 && Number(v.line) <= 65537 &&
  Number.isSafeInteger(v.column) && Number(v.column) >= 1 && Number(v.column) <= 65537;

function range(v: unknown): v is SourceRange {
  if (!record(v) || typeof v.path !== 'string' || !validPath(v.path) ||
      !pos(v.start) || !pos(v.end)) return false;
  const a = v.start as {line: number; column: number};
  const b = v.end as {line: number; column: number};
  return b.line > a.line || (b.line === a.line && b.column >= a.column);
}

// Copy only the validated coordinates, never arbitrary nested Worker data.
function projectRange(value: SourceRange): SourceRange {
  return {
    path: value.path,
    start: { line: value.start.line, column: value.start.column },
    end: { line: value.end.line, column: value.end.column },
  };
}

export function validatedReferencesResult(value: unknown): ReferenceResult {
  if (!record(value) || typeof value.ok !== 'boolean') return invalid();
  if (!value.ok) {
    const answer = decodeWorkerResult({
      ok: false, stdout: '', stderr: '', error: value.error,
      diagnostic: value.diagnostic,
    });
    if (!answer.error || answer.error.startsWith('Invalid or oversized')) return invalid();
    return { ok: false, error: answer.error, diagnostic: answer.diagnostic };
  }
  if (value.symbol === null && value.declaration === null &&
      Array.isArray(value.references) && value.references.length === 0 &&
      value.truncated === false) {
    return { ok: true, symbol: null, declaration: null, references: [], truncated: false };
  }
  const symbol = value.symbol;
  if (!record(symbol) || typeof symbol.name !== 'string' ||
      symbol.name.length === 0 || !isUtf8Text(symbol.name, 256) ||
      typeof symbol.kind !== 'string' || !isUtf8Text(symbol.kind, 32) ||
      (value.declaration !== null && !range(value.declaration)) ||
      !Array.isArray(value.references) ||
      value.references.length > MAX_REFERENCE_RESULTS ||
      typeof value.truncated !== 'boolean') return invalid();
  const sites: ReferenceSite[] = [];
  for (const item of value.references) {
    if (!range(item) || !record(item)) return invalid();
    const kind: unknown = (item as unknown as Record<string, unknown>).kind;
    if (typeof kind !== 'string' || !isUtf8Text(kind, 32)) return invalid();
    sites.push({
      ...projectRange(item), kind,
    });
  }
  return {
    ok: true,
    symbol: { name: symbol.name, kind: symbol.kind },
    declaration: value.declaration === null ? null : projectRange(value.declaration as SourceRange),
    references: sites,
    truncated: value.truncated,
  };
}

export function decodeReferencesReply(raw: unknown): ReferenceResult {
  if (typeof raw !== 'string' || raw.length > MAX_COMPILER_JSON_CHARS) return invalid();
  try { return validatedReferencesResult(JSON.parse(raw)); }
  catch { return invalid(); }
}

const messages: WorkerSessionErrors = {
  cancelled: 'Reference lookup cancelled.',
  startup: 'Unable to start Scarp reference lookup worker.',
  timeout: 'Reference lookup exceeded the 12-second browser limit.',
  crashed: 'Scarp reference lookup worker failed or crashed.',
  unreadable: 'Unreadable reference lookup worker reply.',
  send: 'Unable to send source to the Scarp reference lookup worker.',
};

/** Queries the compiler index in an exclusive, cancellable browser Worker. */
export function findReferences(
  workspace: Workspace, path: string, offset: number, signal?: AbortSignal,
): Promise<ReferenceResult> {
  if (signal?.aborted) return Promise.resolve(failure(messages.cancelled));
  const problem = validateWorkspace(workspace);
  if (problem) return Promise.resolve(failure(problem));
  if (!validPath(path) || !Object.hasOwn(workspace.files, path) ||
      !Number.isSafeInteger(offset) || offset < 0 ||
      offset > new TextEncoder().encode(workspace.files[path]).byteLength) {
    return Promise.resolve(failure('Invalid reference source or position.'));
  }
  return invokeCompilerWorker({
    request: { id: 1, workspace, mode: 'references' as const, path, offset },
    signal, errors: messages, failure,
    decode: reply => validatedReferencesResult(reply.references),
  });
}
