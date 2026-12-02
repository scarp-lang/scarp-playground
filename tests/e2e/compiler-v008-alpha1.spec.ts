import { expect, test } from '@playwright/test';
import { loadExample } from './support/example-switch';

for (const [title, expected] of [
  ['Option-returning collection lookups', 'Collection lookups passed'],
  ['Generic MapKey constraint', 'Generic map keys passed'],
  ['Option lookups across modules', 'Module lookup passed'],
] as const) {
  test('v0.0.8-alpha.1 real WASM: ' + title, async ({ page }) => {
    await page.goto('./');
    await loadExample(page, title);
    await page.getByRole('button', { name: 'Check code' }).click();
    await expect(page.locator('.terminal-output')).toContainText('Checks passed.', { timeout: 30_000 });
    await expect(page.locator('.stdout')).toHaveCount(0);
    await page.getByRole('button', { name: 'Run code' }).click();
    await expect(page.locator('.stdout')).toHaveText(expected + '\n', { timeout: 30_000 });
    await expect(page.locator('.result-status.success')).toBeVisible();
  });
}

test('invalid lookup has no partial output and a fresh run recovers', async ({ page }) => {
  await page.goto('./#code=' + encodeURIComponent('print(1); eprint(2); print(array_get([array: 1], true));'));
  await page.getByRole('button', { name: 'Run code' }).click();
  await expect(page.locator('.result-status.failure')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.stdout')).toHaveCount(0);
  await expect(page.locator('.stderr')).toHaveCount(0);
  await page.goto('./#code=' + encodeURIComponent('print(42);'));
  await page.getByRole('button', { name: 'Run code' }).click();
  await expect(page.locator('.stdout')).toHaveText('42\n', { timeout: 30_000 });
});
