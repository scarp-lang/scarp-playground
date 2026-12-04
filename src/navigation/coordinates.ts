/**
 * Convert Monaco's 1-based UTF-16 columns to file-local compiler UTF-8 bytes.
 * Scan at most the requested prefix, without collecting every newline or
 * allocating a UTF-8 buffer. CRLF is one line break but two source bytes.
 */
export function editorPositionToByteOffset(
  source: string, line: number, column: number,
): number | null {
  if (!Number.isSafeInteger(line) || line < 1 ||
      !Number.isSafeInteger(column) || column < 1) return null;
  let index = 0;
  let bytes = 0;
  let currentLine = 1;
  let currentColumn = 1;
  while (index < source.length) {
    if (currentLine === line && currentColumn === column) return bytes;
    const first = source.charCodeAt(index);
    if (first === 13 || first === 10) {
      if (currentLine === line) return null;
      const width = first === 13 && source.charCodeAt(index + 1) === 10 ? 2 : 1;
      index += width;
      bytes += width;
      currentLine++;
      currentColumn = 1;
      continue;
    }
    const scalar = source.codePointAt(index)!;
    if (scalar >= 0xd800 && scalar <= 0xdfff) return null;
    const width = scalar > 0xffff ? 2 : 1;
    if (currentLine === line && currentColumn + width > column) return null;
    bytes += scalar <= 0x7f ? 1 : scalar <= 0x7ff ? 2 : scalar <= 0xffff ? 3 : 4;
    index += width;
    currentColumn += width;
  }
  return currentLine === line && currentColumn === column ? bytes : null;
}
