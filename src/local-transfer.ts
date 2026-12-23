import { measureUtf8 } from './utf8';

export type TransferResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

const largestLocalTransfer = 2 * 1024 * 1024;

function validByteLimit(limit: number): boolean {
  return Number.isSafeInteger(limit) && limit > 0 && limit <= largestLocalTransfer;
}

/** Read only a user-chosen Blob; never resolve file paths or external URLs. */
export async function readBoundedUtf8File(
  file: Blob, maxBytes: number, signal?: AbortSignal,
): Promise<TransferResult<string>> {
  if (!validByteLimit(maxBytes)) {
    return { ok: false, error: 'The local file size limit is invalid.' };
  }
  if (signal?.aborted) return { ok: false, error: 'The local read was cancelled.' };
  if (!Number.isSafeInteger(file.size) || file.size <= 0 || file.size > maxBytes) {
    return { ok: false, error: 'Choose a nonempty local file within the stated size limit.' };
  }
  try {
    const bytes = await file.arrayBuffer();
    if (signal?.aborted) return { ok: false, error: 'The local read was cancelled.' };
    if (bytes.byteLength !== file.size || bytes.byteLength > maxBytes) {
      return { ok: false, error: 'The local file size changed while reading it.' };
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (!measureUtf8(text, maxBytes).ok) {
      return { ok: false, error: 'The local text exceeds the encoding limit.' };
    }
    return { ok: true, value: text };
  } catch {
    return { ok: false, error: 'The selected file could not be read as UTF-8.' };
  }
}

function safeDownloadName(filename: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,96}\.(?:json|txt)$/.test(filename);
}

/**
 * A click-initiated local download only. The filename cannot carry a path,
 * and the caller chooses the already-reviewed text; no autosave or upload.
 */
export function downloadLocalText(
  text: string, filename: string, kind: 'json' | 'text', maxBytes: number,
): TransferResult<undefined> {
  if (!safeDownloadName(filename) || !validByteLimit(maxBytes) ||
      !measureUtf8(text, maxBytes).ok) {
    return { ok: false, error: 'The download is outside the filename or text size limit.' };
  }
  let url: string | null = null;
  let anchor: HTMLAnchorElement | null = null;
  try {
    const type = kind === 'json' ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8';
    url = URL.createObjectURL(new Blob([text], { type }));
    anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.hidden = true;
    anchor.rel = 'noopener';
    document.body.append(anchor);
    anchor.click();
    const disposable = url;
    setTimeout(() => URL.revokeObjectURL(disposable), 1000);
    url = null;
    return { ok: true, value: undefined };
  } catch {
    return { ok: false, error: 'The browser could not download the reviewed local file.' };
  } finally {
    anchor?.remove();
    if (url) URL.revokeObjectURL(url);
  }
}
