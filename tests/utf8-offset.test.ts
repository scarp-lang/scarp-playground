import { describe, expect, it } from 'vitest';
import { isUtf8ByteBoundary } from '../src/navigation/utf8-offset';

describe('allocation-free compiler UTF-8 byte boundaries', () => {
  it('accepts scalar starts, optionally EOF, but never UTF-8 continuation bytes', () => {
    const source = 'aéन😀z';
    const bytes = new TextEncoder().encode(source);
    for (let offset = 0; offset <= bytes.length + 1; offset++) {
      const start = offset < bytes.length && (bytes[offset] & 0xc0) !== 0x80;
      expect(isUtf8ByteBoundary(source, offset)).toBe(start || offset === bytes.length);
      expect(isUtf8ByteBoundary(source, offset, false)).toBe(start);
    }
  });

  it('rejects invalid and unsafe offsets', () => {
    for (const offset of [-1, 1.2, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1, 999]) {
      expect(isUtf8ByteBoundary('a😀', offset)).toBe(false);
    }
  });

  it('supports large sources and preserves the EOF-only distinction', () => {
    const source = '😀'.repeat(16_384);
    expect(isUtf8ByteBoundary(source, 65_532)).toBe(true);
    expect(isUtf8ByteBoundary(source, 65_533)).toBe(false);
    expect(isUtf8ByteBoundary(source, 65_536)).toBe(true);
    expect(isUtf8ByteBoundary(source, 65_536, false)).toBe(false);
    expect(isUtf8ByteBoundary('', 0)).toBe(true);
    expect(isUtf8ByteBoundary('', 0, false)).toBe(false);
  });

  it('refuses unmatched surrogate characters on the scanned prefix', () => {
    expect(isUtf8ByteBoundary('ok\ud800x', 3)).toBe(false);
    expect(isUtf8ByteBoundary('ok\udc00x', 3)).toBe(false);
  });
});
