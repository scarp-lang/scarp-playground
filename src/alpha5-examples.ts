import type { Example } from './examples';
import learning from '../bridge/tests/fixtures/v007_alpha5/tensor_learning.srp?raw';
import views from '../bridge/tests/fixtures/v007_alpha5/tensor_views.srp?raw';
import fixedWidth from '../bridge/tests/fixtures/v007_alpha5/fixed_width.srp?raw';
import gradient from '../bridge/tests/fixtures/v007_alpha5/scalar_gradient.srp?raw';
import tensorImport from '../bridge/tests/fixtures/v007_alpha5/tensor_import_main.srp?raw';
import tensorModule from '../bridge/tests/fixtures/v007_alpha5/lib/tensors.srp?raw';

// Published alpha.5 interpreter syntax. No native execution or remote training.
export const alpha5Examples: Example[] = [
  {
    title: 'Tensor gradients and SGD',
    description: 'Published shaped matrix multiplication, automatic gradient and weight update (v0.0.7-alpha.5)',
    entry: 'main.srp', files: { 'main.srp': learning },
  },
  {
    title: 'Tensor views and Lifetime',
    description: 'Immutable tensor snapshots retain their values after reassignment (v0.0.7-alpha.5)',
    entry: 'main.srp', files: { 'main.srp': views },
  },
  {
    title: 'Exact 128-bit integers',
    description: 'Signed and unsigned conversion, division, shifts and explicit overflow modes (v0.0.7-alpha.5)',
    entry: 'main.srp', files: { 'main.srp': fixedWidth },
  },
  {
    title: 'Scalar automatic differentiation',
    description: 'Evaluate a scalar polynomial and its derivative at changing inputs (v0.0.7-alpha.5)',
    entry: 'main.srp', files: { 'main.srp': gradient },
  },
  {
    title: 'Tensor types across modules',
    description: 'Typed tensor parameters, scalar broadcasting and immutable module inputs (v0.0.7-alpha.5)',
    entry: 'main.srp', files: { 'main.srp': tensorImport, 'lib/tensors.srp': tensorModule },
  },
];
