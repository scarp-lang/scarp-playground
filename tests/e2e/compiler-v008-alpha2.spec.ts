import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { loadExample } from './support/example-switch';

for (const [title, fixture] of [
  ['Tiny sampled areas', 'tiny_sampled_area'],
  ['Tiny median and quantile midpoints', 'tiny_quantiles'],
] as const) {
  test('v0.0.8-alpha.2 real WASM: ' + title, async ({ page }) => {
    const golden = readFileSync(new URL(
      '../../bridge/tests/fixtures/v008_alpha2/' + fixture + '.stdout', import.meta.url,
    ), 'utf8');
    await page.goto('./');
    await loadExample(page, title);
    const output = page.locator('.stdout');
    await page.getByRole('button', { name: 'Verify code' }).click();
    await expect(page.locator('.terminal-output')).toContainText('Static verification passed.', { timeout: 30_000 });
    await expect(output).toHaveCount(0);
    await page.getByRole('button', { name: 'Check code' }).click();
    await expect(page.locator('.terminal-output')).toContainText('Checks passed.', { timeout: 30_000 });
    await expect(output).toHaveCount(0);
    await page.getByRole('button', { name: 'Run code' }).click();
    await expect(output).toBeVisible({ timeout: 30_000 });
    expect(await output.textContent()).toBe(golden);
    await expect(page.locator('.stderr')).toHaveCount(0);
  });
}

test('v0.0.8-alpha.2 reports nominal complexity without partial output', async ({ page }) => {
  const source = '// कसौटी\nrecord Payload { full: array<integer, 31> }\n'
    + 'print(0); eprint(0);\nbind value: array<record Payload, 1986> = 0;\n';
  await page.goto('./#code=' + encodeURIComponent(source));
  await page.getByRole('button', { name: 'Run code' }).click();
  await expect(page.locator('.error-title')).toContainText('E0047', { timeout: 30_000 });
  await expect(page.locator('.error-title')).toContainText('main.srp:4:');
  await expect(page.locator('.stdout')).toHaveCount(0);
  await expect(page.locator('.stderr')).toHaveCount(0);

  await page.goto('./#code=' + encodeURIComponent('print(17);'));
  await page.getByRole('button', { name: 'Run code' }).click();
  await expect(page.locator('.stdout')).toHaveText('17\n', { timeout: 30_000 });
});
