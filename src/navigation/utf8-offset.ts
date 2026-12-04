/**
 * Validate a file-local UTF-8 byte offset without allocating an encoded
 * source copy. Callers must first validate the source workspace, including
 * Unicode. The offset must begin a scalar; rename disallows EOF.
 */
export function isUtf8ByteBoundary(
  source: string, offset: number, allowEnd = true,
): boolean {
  if (!Number.isSafeInteger(offset) || offset < 0) return false;
  let bytes = 0;
  for (let index = 0; index < source.length;) {
    if (bytes === offset) return true;
    const scalar = source.codePointAt(index)!;
    if (scalar >= 0xd800 && scalar <= 0xdfff) return false;
    bytes += scalar <= 0x7f ? 1 : scalar <= 0x7ff ? 2 : scalar <= 0xffff ? 3 : 4;
    if (bytes > offset) return false;
    index += scalar > 0xffff ? 2 : 1;
  }
  return allowEnd && bytes === offset;
}
