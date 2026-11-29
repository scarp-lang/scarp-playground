import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { examples } from '../src/examples';
import { alpha5Examples } from '../src/alpha5-examples';
import { editorCompletionHints } from '../src/editor-completions';
import { validateWorkspace } from '../src/workspace';

const fixtures = [
  ['Tensor gradients and SGD', 'tensor_learning.srp'],
  ['Tensor views and Lifetime', 'tensor_views.srp'],
  ['Exact 128-bit integers', 'fixed_width.srp'],
  ['Scalar automatic differentiation', 'scalar_gradient.srp'],
  ['Tensor types across modules', 'tensor_import_main.srp'],
] as const;
const read = (name: string) => readFileSync(new URL(
  '../bridge/tests/fixtures/v007_alpha5/' + name, import.meta.url,
), 'utf8');

describe('alpha.5 learning integration', () => {
  it('includes every fixture exactly once without changing the default example', () => {
    expect(alpha5Examples).toHaveLength(fixtures.length);
    expect(examples[0]).not.toBe(alpha5Examples[0]);
    for (const [title, source] of fixtures) {
      const matches = examples.filter(example => example.title === title);
      expect(matches).toHaveLength(1);
      const example = matches[0];
      expect(example.description).toContain('v0.0.7-alpha.5');
      expect(example.entry).toBe('main.srp');
      expect(example.files['main.srp']).toBe(read(source));
      expect(validateWorkspace({ entry: example.entry, files: example.files })).toBeNull();
      expect(example.stdin).toBeUndefined();
      expect(example.allowPrompts).toBeUndefined();
    }
  });

  it('preserves the exact local tensor module', () => {
    const example = examples.find(item => item.title === 'Tensor types across modules')!;
    expect(Object.keys(example.files).sort()).toEqual(['lib/tensors.srp', 'main.srp']);
    expect(example.files['lib/tensors.srp']).toBe(read('lib/tensors.srp'));
  });

  it('offers verified tensor, gradient and wide-integer syntax hints', () => {
    const files = { 'main.srp': '' };
    const hints = (prefix: string) => editorCompletionHints(prefix, 'main.srp', files);
    expect(hints('tensor_').map(item => item.label)).toEqual(expect.arrayContaining([
      'tensor_sum', 'tensor_sum_axis', 'tensor_reshape', 'tensor_value_grad', 'tensor_sgd',
    ]));
    expect(hints('value_grad')[0]?.insertText).toContain('value_grad(');
    expect(hints('to_u128')[0]?.insertText).toBe('to_u128(${1:value})');
    expect(hints('// tensor_')).toEqual([]);
    expect(hints('print("tensor_')).toEqual([]);
    expect(hints('native_exec')).toEqual([]);
  });
});
