import { describe, expect, it } from 'vitest';
import { editorPositionToByteOffset } from '../src/navigation/coordinates';

describe('Monaco UTF-16 to compiler UTF-8 source offsets', () => {
  it('preserves ASCII and column-after-token boundaries', () => {
    expect(editorPositionToByteOffset('bind x = 2;', 1, 6)).toBe(5);
    expect(editorPositionToByteOffset('bind x = 2;', 1, 12)).toBe(11);
  });

  it('converts astral characters and disallows the middle of surrogate pairs', () => {
    const source = 'a😀b';
    expect(editorPositionToByteOffset(source, 1, 1)).toBe(0);
    expect(editorPositionToByteOffset(source, 1, 2)).toBe(1);
    expect(editorPositionToByteOffset(source, 1, 3)).toBeNull();
    expect(editorPositionToByteOffset(source, 1, 4)).toBe(5);
    expect(editorPositionToByteOffset(source, 1, 5)).toBe(6);
  });

  it('counts CRLF and standalone LF bytes while leaving Unicode scalars intact', () => {
    const source = 'é😀\r\nx\ny';
    expect(editorPositionToByteOffset(source, 2, 1)).toBe(8);
    expect(editorPositionToByteOffset(source, 2, 2)).toBe(9);
    expect(editorPositionToByteOffset(source, 3, 1)).toBe(10);
  });

  it('rejects out-of-range, fractional, negative and non-existent positions', () => {
    for (const [line, col] of [[0,1], [1,0], [-1,1], [1,2.5], [2,1], [1,4]]) {
      expect(editorPositionToByteOffset('x', line, col)).toBeNull();
    }
    expect(editorPositionToByteOffset('x', 1, 2)).toBe(1);
  });
});

describe('single-pass Unicode source navigation regressions', () => {
  it('preserves CRLF, CR, LF, and empty final line offsets', () => {
    const source = 'a\r\nb\rc\nd\n';
    expect(editorPositionToByteOffset(source, 1, 2)).toBe(1);
    expect(editorPositionToByteOffset(source, 2, 1)).toBe(3);
    expect(editorPositionToByteOffset(source, 3, 1)).toBe(5);
    expect(editorPositionToByteOffset(source, 4, 1)).toBe(7);
    expect(editorPositionToByteOffset(source, 5, 1)).toBe(9);
    expect(editorPositionToByteOffset(source, 1, 3)).toBeNull();
    expect(editorPositionToByteOffset(source, 6, 1)).toBeNull();
  });

  it('resolves a maximal newline-heavy source without collecting line breaks', () => {
    const source = 'a\n'.repeat(32_768);
    expect(editorPositionToByteOffset(source, 32_769, 1)).toBe(65_536);
    expect(editorPositionToByteOffset(source, 32_769, 2)).toBeNull();
  });

  it('agrees with independently encoded scalar-aligned source prefixes', () => {
    const source = 'a😀é\r\nहिंदी\n\rfinish\r\n';
    const breaks = [...source.matchAll(/\r\n|\r|\n/g)];
    for (let line = 1; line <= breaks.length + 1; line++) {
      const start = line === 1 ? 0 : breaks[line - 2].index! + breaks[line - 2][0].length;
      const end = breaks[line - 1]?.index ?? source.length;
      for (let units = 0; units <= end - start; units++) {
        const index = start + units;
        const split = units > 0 && index < end &&
          /[\uD800-\uDBFF]/.test(source[index - 1]) &&
          /[\uDC00-\uDFFF]/.test(source[index]);
        const expected = split ? null : new TextEncoder().encode(source.slice(0, index)).byteLength;
        expect(editorPositionToByteOffset(source, line, units + 1)).toBe(expected);
      }
    }
  });
});
