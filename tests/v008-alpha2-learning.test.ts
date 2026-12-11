import { describe, expect, it } from 'vitest';
import { alpha8NumericsExamples } from '../src/v008-alpha2-examples';
import { examples } from '../src/examples';
import { filterExamples } from '../src/example-search';
import { validateWorkspace } from '../src/workspace';

describe('v0.0.8-alpha.2 numerical examples', () => {
  it('registers two bounded source-only workspaces under the new version', () => {
    expect(filterExamples(examples, 'v0.0.8-alpha.2').map(hit => hit.example))
      .toEqual(alpha8NumericsExamples);
    expect(alpha8NumericsExamples).toHaveLength(2);
    for (const { entry, files } of alpha8NumericsExamples) {
      expect(validateWorkspace({ entry, files })).toBeNull();
    }
  });
});
