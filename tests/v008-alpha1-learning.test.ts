import { describe, expect, it } from 'vitest';
import { alpha8Examples } from '../src/v008-alpha1-examples';
import { examples } from '../src/examples';
import { validateWorkspace } from '../src/workspace';

describe('v0.0.8-alpha.1 collection lookup examples', () => {
  it('registers each bounded workspace exactly once', () => {
    expect(alpha8Examples).toHaveLength(3);
    for (const example of alpha8Examples) {
      expect(examples.filter((item) => item.title === example.title)).toEqual([example]);
      expect(validateWorkspace({ entry: example.entry, files: example.files })).toBeNull();
      expect(example.description).toContain('v0.0.8-alpha.1');
    }
  });
  it('keeps typed collection operations and module sources in Scarp', () => {
    expect(alpha8Examples[0].files['main.srp']).toContain('array_get(');
    expect(alpha8Examples[0].files['main.srp']).toContain('list_get(');
    expect(alpha8Examples[1].files['main.srp']).toContain('K: MapKey');
    expect(alpha8Examples[2].files['lookup.srp']).toContain('return map_get(items, key);');
  });
});
