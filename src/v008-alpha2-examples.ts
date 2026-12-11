import type { Example } from './examples';
import tinyArea from '../bridge/tests/fixtures/v008_alpha2/tiny_sampled_area.srp?raw';
import tinyQuantiles from '../bridge/tests/fixtures/v008_alpha2/tiny_quantiles.srp?raw';

export const alpha8NumericsExamples: Example[] = [
  {
    title: 'Tiny sampled areas',
    description: 'Keep small nonzero trapezoids and cumulative areas (v0.0.8-alpha.2)',
    entry: 'main.srp',
    files: { 'main.srp': tinyArea },
  },
  {
    title: 'Tiny median and quantile midpoints',
    description: 'Round a midpoint to the nearest even floating-point unit (v0.0.8-alpha.2)',
    entry: 'main.srp',
    files: { 'main.srp': tinyQuantiles },
  },
];
