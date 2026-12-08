/**
 * Use the same context-independent casing for a literal query and the
 * original text it searches. Whole-string lowercase may turn uppercase
 * sigma into final ς based on its neighbours; σ and ς should both match.
 * Other scalars retain the existing lowercase behavior, including İ → i̇.
 * This is neither locale-specific casing nor Unicode normalization.
 */
function lowercaseScalar(scalar: string): string {
  return scalar === 'ς' ? 'σ' : scalar.toLowerCase();
}

export function foldLiteralQuery(source: string): string {
  let text = '';
  for (const scalar of source) text += lowercaseScalar(scalar);
  return text;
}

/** Track each folded UTF-16 unit back to the entire original scalar. */
export function foldLiteralLine(source: string): {
  text: string;
  starts: number[];
  ends: number[];
} {
  let text = '';
  let offset = 0;
  const starts: number[] = [];
  const ends: number[] = [];
  for (const scalar of source) {
    const lower = lowercaseScalar(scalar);
    const end = offset + scalar.length;
    for (let i = 0; i < lower.length; i++) {
      starts.push(offset);
      ends.push(end);
    }
    text += lower;
    offset = end;
  }
  return { text, starts, ends };
}
