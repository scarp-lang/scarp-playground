import { MAX_PROGRAM_INPUT_BYTES } from '../runner/limits';
import { measureUtf8 } from '../utf8';
import { reviewError, reviewOk, type ReviewResult } from '../workspace-review/bundle';

export const SCENARIO_FORMAT = 'scarp-playground-scenarios';
export const SCENARIO_VERSION = 1;
export const MAX_SCENARIO_ROWS = 8;
export const MAX_SCENARIO_LABEL_BYTES = 80;
export const MAX_SCENARIO_TITLE_BYTES = 100;
export const MAX_SCENARIO_NOTE_BYTES = 1024;
export const MAX_SCENARIO_INPUT_TOTAL_BYTES = 64 * 1024;
export const MAX_SCENARIO_FILE_BYTES = 6 * MAX_SCENARIO_INPUT_TOTAL_BYTES + 16384;
export const MAX_SCENARIO_TEMPLATE_VALUES_BYTES = 4096;
export const SCENARIO_VALUE_MARKER = '{{value}}';

export type ComparisonPolicy = 'all-output' | 'stdout-only' | 'outcome-only';

export const comparisonPolicyLabels: Readonly<Record<ComparisonPolicy, string>> = Object.freeze({
  'all-output': 'Exact stdout and stderr',
  'stdout-only': 'Exact stdout only',
  'outcome-only': 'Success or diagnostic code only',
});

export type ScenarioCase = Readonly<{
  id: string;
  label: string;
  stdin: string;
  prompts: boolean;
}>;

export type ScenarioCatalog = Readonly<{
  format: typeof SCENARIO_FORMAT;
  version: typeof SCENARIO_VERSION;
  title: string;
  note: string;
  policy: ComparisonPolicy;
  cases: readonly ScenarioCase[];
}>;

export type CatalogBudget = Readonly<{
  rows: number;
  inputBytes: number;
  promptRows: number;
  emptyRows: number;
}>;

export type CaseTemplate = Readonly<{
  labelPrefix: string;
  stdinTemplate: string;
  values: string;
  prompts: boolean;
}>;

const exactCatalogKeys = ['format', 'version', 'title', 'note', 'policy', 'cases'] as const;
const exactCaseKeys = ['id', 'label', 'stdin', 'prompts'] as const;
const idPattern = /^case-[1-9][0-9]{0,3}$/;

function record(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function fields(value: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function oneLineLabel(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim() === value && !!value &&
    !/[\u0000-\u001f\u007f\u2028\u2029]/u.test(value) && measureUtf8(value, max).ok;
}

export function isScenarioPolicy(value: unknown): value is ComparisonPolicy {
  return typeof value === 'string' && Object.hasOwn(comparisonPolicyLabels, value);
}

function inputBytes(value: string): number {
  const measure = measureUtf8(value, MAX_PROGRAM_INPUT_BYTES);
  if (!measure.ok) throw new Error('A scenario input exceeded its byte or Unicode limit.');
  return measure.bytes;
}

export function newScenarioCatalog(): ScenarioCatalog {
  return {
    format: SCENARIO_FORMAT,
    version: SCENARIO_VERSION,
    title: 'Workspace behavior comparison',
    note: '',
    policy: 'all-output',
    cases: [{ id: 'case-1', label: 'No input', stdin: '', prompts: false }],
  };
}

/**
 * Scenario files contain input definitions only. Do not let them carry
 * source, executable URLs, a selected workspace or previously observed results.
 */
export function validateScenarioCatalog(value: unknown): ReviewResult<ScenarioCatalog> {
  if (!record(value) || value.format !== SCENARIO_FORMAT || value.version !== SCENARIO_VERSION) {
    return reviewError('bad-version', 'Choose a Scarp Playground scenario catalog, version 1.');
  }
  if (!fields(value, exactCatalogKeys)) {
    return reviewError('wrong-shape', 'Unexpected fields in the scenario catalog.');
  }
  if (!oneLineLabel(value.title, MAX_SCENARIO_TITLE_BYTES) ||
      typeof value.note !== 'string' ||
      !measureUtf8(value.note, MAX_SCENARIO_NOTE_BYTES).ok ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value.note)) {
    return reviewError('metadata', 'Provide a short one-line title and a bounded UTF-8 note.');
  }
  if (!isScenarioPolicy(value.policy)) {
    return reviewError('wrong-shape', 'Select a supported output comparison policy.');
  }
  if (!Array.isArray(value.cases) || value.cases.length < 1 || value.cases.length > MAX_SCENARIO_ROWS) {
    return reviewError('too-large', 'A comparison needs one to eight explicitly selected scenarios.');
  }
  const cases: ScenarioCase[] = [];
  const ids = new Set<string>();
  const labels = new Set<string>();
  let total = 0;

  for (const [index, item] of value.cases.entries()) {
    const prefix = 'Scenario ' + (index + 1) + ': ';
    if (!record(item) || !fields(item, exactCaseKeys) ||
        typeof item.id !== 'string' || !idPattern.test(item.id) ||
        !oneLineLabel(item.label, MAX_SCENARIO_LABEL_BYTES) || typeof item.prompts !== 'boolean') {
      return reviewError('wrong-shape', prefix + 'invalid ID, label or prompt toggle.');
    }
    if (ids.has(item.id) || labels.has(item.label)) {
      return reviewError('duplicate', prefix + 'IDs and labels must be unique.');
    }
    if (typeof item.stdin !== 'string' || !measureUtf8(item.stdin, MAX_PROGRAM_INPUT_BYTES).ok) {
      return reviewError('too-large', prefix + 'input must be valid UTF-8 within 16 KiB.');
    }
    total += inputBytes(item.stdin);
    if (total > MAX_SCENARIO_INPUT_TOTAL_BYTES) {
      return reviewError('too-large', 'Combined scenario input must fit 64 KiB.');
    }
    ids.add(item.id);
    labels.add(item.label);
    cases.push(Object.freeze({
      id: item.id, label: item.label, stdin: item.stdin, prompts: item.prompts,
    }));
  }
  return reviewOk(Object.freeze({
    format: SCENARIO_FORMAT,
    version: SCENARIO_VERSION,
    title: value.title,
    note: value.note,
    policy: value.policy,
    cases: Object.freeze(cases),
  }));
}

export function parseScenarioCatalog(raw: string): ReviewResult<ScenarioCatalog> {
  if (typeof raw !== 'string' || !measureUtf8(raw, MAX_SCENARIO_FILE_BYTES).ok) {
    return reviewError('too-large', 'The encoded scenario catalog is too large or invalid Unicode.');
  }
  try {
    return validateScenarioCatalog(JSON.parse(raw) as unknown);
  } catch {
    return reviewError('bad-json', 'Could not read the scenario catalog as JSON.');
  }
}

export function serializeScenarioCatalog(raw: unknown): ReviewResult<string> {
  const parsed = validateScenarioCatalog(raw);
  if (!parsed.ok) return parsed;
  const json = JSON.stringify(parsed.value, null, 2) + '\n';
  return measureUtf8(json, MAX_SCENARIO_FILE_BYTES).ok
    ? reviewOk(json)
    : reviewError('too-large', 'The encoded scenario catalog exceeds the export limit.');
}

export function scenarioBudget(catalog: ScenarioCatalog): CatalogBudget {
  let total = 0;
  let prompts = 0;
  let empty = 0;
  for (const item of catalog.cases) {
    total += inputBytes(item.stdin);
    if (item.prompts) prompts++;
    if (!item.stdin) empty++;
  }
  return { rows: catalog.cases.length, inputBytes: total, promptRows: prompts, emptyRows: empty };
}

function firstUnusedId(cases: readonly ScenarioCase[]): string {
  const ids = new Set(cases.map(item => item.id));
  for (let i = 1; i <= MAX_SCENARIO_ROWS + 1; i++) {
    const name = 'case-' + i;
    if (!ids.has(name)) return name;
  }
  throw new RangeError('No available scenario ID.');
}

function firstUnusedLabel(cases: readonly ScenarioCase[], stem: string): string | null {
  const labels = new Set(cases.map(item => item.label));
  for (let i = 1; i <= MAX_SCENARIO_ROWS + 1; i++) {
    const label = stem + ' ' + i;
    if (!labels.has(label) && oneLineLabel(label, MAX_SCENARIO_LABEL_BYTES)) return label;
  }
  return null;
}

export function addScenarioCase(
  catalog: ScenarioCatalog, initial?: Pick<ScenarioCase, 'stdin' | 'prompts'>,
): ReviewResult<ScenarioCatalog> {
  const checked = validateScenarioCatalog(catalog);
  if (!checked.ok) return checked;
  if (catalog.cases.length >= MAX_SCENARIO_ROWS) {
    return reviewError('too-large', 'Remove one scenario before adding another.');
  }
  const label = firstUnusedLabel(catalog.cases, 'Scenario');
  if (!label) return reviewError('metadata', 'Could not allocate a distinct scenario label.');
  return validateScenarioCatalog({
    ...catalog, cases: [...catalog.cases, {
      id: firstUnusedId(catalog.cases),
      label,
      stdin: initial?.stdin ?? '',
      prompts: initial?.prompts ?? false,
    }],
  });
}

export function moveScenarioRow(
  catalog: ScenarioCatalog, id: string, offset: -1 | 1,
): ReviewResult<ScenarioCatalog> {
  const checked = validateScenarioCatalog(catalog);
  if (!checked.ok) return checked;
  if (offset !== -1 && offset !== 1) return reviewError('wrong-shape', 'Unsupported move direction.');
  const cases = checked.value.cases.slice();
  const position = cases.findIndex(row=>row.id === id);
  const destination = position + offset;
  if (position < 0 || destination < 0 || destination >= cases.length) {
    return reviewError('wrong-shape', 'This scenario is already at that boundary.');
  }
  [cases[position], cases[destination]] = [cases[destination], cases[position]];
  return validateScenarioCatalog({ ...checked.value, cases });
}

/**
 * Expand one literal value per nonempty input line. This substitutes
 * ONLY buffered stdin; there is no source or expression interpolation.
 */
export function appendTemplatedScenarios(
  catalog: ScenarioCatalog, spec: CaseTemplate,
): ReviewResult<ScenarioCatalog> {
  const checked = validateScenarioCatalog(catalog);
  if (!checked.ok) return checked;
  if (!oneLineLabel(spec.labelPrefix, MAX_SCENARIO_LABEL_BYTES - 4) ||
      typeof spec.prompts !== 'boolean' ||
      typeof spec.stdinTemplate !== 'string' ||
      !measureUtf8(spec.stdinTemplate, MAX_PROGRAM_INPUT_BYTES).ok ||
      typeof spec.values !== 'string' ||
      !measureUtf8(spec.values, MAX_SCENARIO_TEMPLATE_VALUES_BYTES).ok) {
    return reviewError('metadata', 'Use a short label prefix, bounded template and UTF-8 values.');
  }
  const parts = spec.stdinTemplate.split(SCENARIO_VALUE_MARKER);
  if (parts.length !== 2) {
    return reviewError('wrong-shape', 'Place exactly one literal {{value}} marker in the buffered input template.');
  }
  const rows = spec.values.split(/\r\n|\r|\n/);
  if (rows.at(-1) === '') rows.pop();
  if (!rows.length || rows.some(row => !row.length) ||
      rows.length + catalog.cases.length > MAX_SCENARIO_ROWS) {
    return reviewError('too-large', 'Use nonempty values on separate lines within the remaining scenario capacity.');
  }
  const cases = checked.value.cases.slice();
  for (const value of rows) {
    const label = firstUnusedLabel(cases, spec.labelPrefix);
    if (!label) return reviewError('metadata', 'The generated labels would not be unique and bounded.');
    cases.push({
      id: firstUnusedId(cases),
      label,
      stdin: parts[0] + value + parts[1],
      prompts: spec.prompts,
    });
  }
  return validateScenarioCatalog({ ...checked.value, cases });
}
