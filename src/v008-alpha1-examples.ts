import type { Example } from './examples';
import lookup from '../bridge/tests/fixtures/v008_alpha1/lookup.srp?raw';
import generic from '../bridge/tests/fixtures/v008_alpha1/generic.srp?raw';
import moduleSource from '../bridge/tests/fixtures/v008_alpha1/module.srp?raw';
import helper from '../bridge/tests/fixtures/v008_alpha1/lookup_module.srp?raw';

export const alpha8Examples: Example[] = [
  { title: 'Option-returning collection lookups', description: 'Typed Some and None for maps, arrays and lists (v0.0.8-alpha.1)', entry: 'main.srp', files: { 'main.srp': lookup } },
  { title: 'Generic MapKey constraint', description: 'Integer, boolean and string keys with generic Option values (v0.0.8-alpha.1)', entry: 'main.srp', files: { 'main.srp': generic } },
  { title: 'Option lookups across modules', description: 'Generic lookup results retain their nominal Option type across imports (v0.0.8-alpha.1)', entry: 'main.srp', files: { 'main.srp': moduleSource, 'lookup.srp': helper } },
];
