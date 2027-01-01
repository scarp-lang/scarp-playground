import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { examples } from '../src/examples';
import { validateWorkspace } from '../src/workspace';

describe('shipped compiler-backed learning examples', () => {
  it('uses unique titles and runnable, bounded .srp workspace layouts', () => {
    expect(new Set(examples.map((example) => example.title)).size).toBe(examples.length);
    for (const example of examples) {
      expect(example.description.length).toBeGreaterThan(0);
      expect(validateWorkspace({ entry: example.entry, files: example.files })).toBeNull();
      expect(Object.keys(example.files).length).toBeGreaterThan(0);
      expect(Object.values(example.files).every((source) => source.length > 0)).toBe(true);
      if (example.stdin !== undefined) {
        expect(new TextEncoder().encode(example.stdin).byteLength).toBeLessThanOrEqual(16 * 1024);
      }
    }
  });
  it('keeps alpha.7 Unicode escapes as source bytes, not JS escapes', () => {
    const conditional = examples.find((example) => example.title === 'Conditional values + Unicode escapes');
    expect(conditional).toBeDefined();
    const source = conditional!.files['main.srp'];
    expect(source).toContain(String.raw`\u{1F44B}`);
    expect(source).toContain('elif score >= 60');
    expect(source).toContain('if true { 7 } else { 1 / 0 }');
  });

  it('ships the published alpha.9 BigInt fixtures without JS arithmetic emulation', () => {
    const arithmetic = examples.find((example) => example.title === 'Exact big integers');
    expect(arithmetic?.files['main.srp']).toContain('bind a: bigint = bigint(');
    expect(arithmetic?.files['main.srp']).toContain('bigint_to_integer(one)');
    const modules = examples.find((example) => example.title === 'BigInt across modules');
    expect(modules?.files['main.srp']).toContain('exact.twice(bigint(');
    expect(modules?.files['modules/bigint_math.srp']).toContain('pub pure funcra twice(n: bigint) -> bigint');
  });

  it('ships alpha.10 arrays, BigInt arithmetic and explicit input examples', () => {
    const arrays = examples.find((example) => example.title === 'Fixed-size arrays');
    expect(arrays?.files['main.srp']).toContain('[array: [array: 1, 2]');
    expect(arrays?.files['main.srp']).toContain('array<string, 2>');
    const bigints = examples.find((example) => example.title === 'Advanced BigInt');
    expect(bigints?.files['main.srp']).toContain('bigint_divmod(');
    expect(bigints?.files['main.srp']).toContain('bigint_pow(');
    const input = examples.find((example) => example.title === 'EOF-aware input');
    expect(input?.files['main.srp']).toContain('try_read_line()');
    expect(input?.stdin).toContain('café 🌍');
    const fallback = examples.find((example) => example.title === 'Input with fallback');
    expect(fallback?.files['main.srp']).toContain('read_line_or("Guest")');
    expect(fallback?.stdin).toBe('Ada\n');
  });

  it('includes real exact decimal fixtures and transient stdin without host prompts', () => {
    const exact = examples.find((e) => e.title === 'Exact decimal arithmetic');
    expect(exact?.files['main.srp']).toContain('decimal_format(total, 2, "half_even")');
    expect(exact?.files['main.srp']).toContain('array<decimal, 2>');
    const imported = examples.find((e) => e.title === 'Decimal across modules');
    expect(imported?.files['math/price.srp']).toContain('-> decimal');
    const input = examples.find((e) => e.title === 'Buffered decimal input');
    expect(input?.files['main.srp']).toContain('decimal(read_line())');
    expect(input?.files['main.srp']).not.toContain('input_decimal(');
    expect(input?.stdin).toBe('1.225\n');
  });


  it('ships exactly the published alpha.12 structured data examples and multi-file task board', () => {
    for (const title of [
      'Data destructuring', 'Typed records and lists', 'Typed immutable maps',
      'Option/Result propagation', 'Map projections', 'Task board across modules',
    ]) {
      const example = examples.find(e => e.title === title);
      expect(example).toBeDefined();
      expect(example!.description).toContain('alpha.12');
      expect(validateWorkspace({ entry: example!.entry, files: example!.files })).toBeNull();
    }
    const task = examples.find(e => e.title === 'Task board across modules')!;
    expect(task.files['main.srp']).toContain('tasks.apply(');
    expect(task.files['board.srp']).toContain('pub variant Action');
    expect(task.files['board.srp']).toContain('list_push(');
    expect(task.files['board.srp']).toContain('map_set(');
    expect(task.files['board.srp']).toContain('result<record Board, string>');
    const maps = examples.find(e => e.title === 'Typed immutable maps')!;
    expect(maps.files['main.srp']).toContain('map<boolean, string>');
    expect(maps.files['main.srp']).toContain('map<integer, list<integer>>');
  });

  it('ships alpha.16 statistics and Unicode modules in bounded workspaces', () => {
    const stats = examples.find((example) => example.title === 'Median and quantiles');
    const utils = examples.find((example) => example.title === 'Unicode and integer utilities');
    expect(stats?.description).toContain('alpha.16');
    expect(utils?.description).toContain('alpha.16');
    expect(stats?.files['main.srp']).toContain('print(quantile(samples, 0.25));');
    expect(stats?.files['main.srp']).toContain('window(samples, 1, 3)');
    expect(utils?.files['main.srp']).toContain('collections.labels()');
    expect(utils?.files['modules/collection_tools.srp']).toContain('pub pure funcra labels(');
    expect(validateWorkspace({ entry: utils!.entry, files: utils!.files })).toBeNull();
  });

  it('ships byte-exact alpha.17 interactive fixture with explicit ephemeral opt-in', () => {
    const sample = examples.find((item) => item.title === 'Typed Boolean prompts');
    expect(sample).toBeDefined();
    expect(sample?.description).toContain('alpha.17');
    expect(sample?.allowPrompts).toBe(true);
    expect(sample?.files['main.srp']).toBe(readFileSync(new URL(
      '../bridge/tests/fixtures/alpha17/boolean_prompt.srp', import.meta.url,
    ), 'utf8'));
    expect(sample?.stdin).toBe(readFileSync(new URL(
      '../bridge/tests/fixtures/alpha17/boolean_prompt.stdin', import.meta.url,
    ), 'utf8'));
    expect(readFileSync(new URL(
      '../bridge/tests/fixtures/alpha17/boolean_prompt.stdout', import.meta.url,
    ), 'utf8')).toBe("Continue (true/false)? Continue (true/false)? Continuing\nStopped\n");
  });

  it('opts in only the reviewed buffered-prompt examples', () => {
    const division = examples.find((item) => item.title === 'Safe integer division');
    expect(division?.entry).toBe('main.srp');
    expect(division?.stdin).toBe('20\n4\n');
    expect(division?.files['main.srp']).toContain('input_integer(');
    expect(division?.files['main.srp']).toContain('integer_to_text(');
    expect(examples.filter((item) => item.allowPrompts === true).map((item) => item.title).sort())
      .toEqual(['Safe integer division', 'Typed Boolean prompts']);
  });

  it('ships the released alpha.8 assertion fixture with no obsolete prerelease caveat', () => {
    const fixture = examples.find((example) => example.title === 'Boolean assertions');
    expect(fixture).toBeDefined();
    const source = fixture!.files['main.srp'];
    expect(source).toContain('assert(value >= 0, "value must be nonnegative");');
    expect(source).toContain('assert(sum == 3, "sum of 0, 1, 2 is 3");');
    expect(source).not.toContain('unreleased assertion development branch');
  });
});

describe('alpha.4 learning workspaces', () => {
  it('ships exact fixture bytes, unique titles and no prompt or stdin settings', () => {
    const cases = [{"title":"Mutual recursion and GCD","files":{"main.srp":"native_recursive_entry.srp"}},{"title":"Nested aggregate snapshots","files":{"main.srp":"native_nested_aggregate_locals.srp"}},{"title":"BigInt wide exponents","files":{"main.srp":"bigint_wide_exponents.srp"}},{"title":"Contextual generic imports","files":{"main.srp":"context/main.srp","lib.srp":"context/lib.srp"}},{"title":"BigInt sequences and number theory","files":{"main.srp":"bigint_number_theory.srp"}}];
    for (const item of cases) {
      const example = examples.find(e => e.title === item.title);
      expect(example).toBeDefined();
      expect(example?.description).toContain('v0.0.7-alpha.4');
      expect(example?.entry).toBe('main.srp');
      expect(example?.stdin).toBeUndefined();
      expect(example?.allowPrompts).toBeUndefined();
      expect(Object.keys(example!.files).sort()).toEqual(Object.keys(item.files).sort());
      for (const [path, fixture] of Object.entries(item.files)) {
        expect(example!.files[path]).toBe(readFileSync(new URL(
          '../bridge/tests/fixtures/v007_alpha4/' + fixture, import.meta.url,
        ), 'utf8'));
      }
    }
  });
});
