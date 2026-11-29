import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { loadExample } from './support/example-switch';

const cases = [
  ['Tensor gradients and SGD', 'tensor_learning'],
  ['Tensor views and Lifetime', 'tensor_views'],
  ['Exact 128-bit integers', 'fixed_width'],
  ['Scalar automatic differentiation', 'scalar_gradient'],
  ['Tensor types across modules', 'tensor_import_main'],
] as const;

for (const [title, fixture] of cases) {
  test(`alpha.5 real WASM: ${title}`, async ({ page }) => {
    const expected = readFileSync(new URL(
      '../../bridge/tests/fixtures/v007_alpha5/' + fixture + '.stdout', import.meta.url,
    ), 'utf8');
    await page.goto('./');
    await loadExample(page, title);
    await page.getByRole('button', { name: 'Check code' }).click();
    await expect(page.locator('.terminal-output')).toContainText('Checks passed.', { timeout: 30_000 });
    await expect(page.locator('.stdout')).toHaveCount(0);
    await page.getByRole('button', { name: 'Run code' }).click();
    await expect(page.locator('.stdout')).toHaveText(expected, { timeout: 30_000 });
    await expect(page.locator('.result-status.success')).toBeVisible();
  });
}

for (const [code, source] of [
  ['E0088', 'bind data: tensor<float, 2, 2> = [[1.0], [2.0]];'],
  ['E0089', 'print(1); bind data: tensor<float, 2> = [1.0, 2.0]; print(data[2]);'],
  ['E0090', 'bind x = 2.0; print(value_grad(x + x, x * x));'],
  ['E0091', 'print(1); eprint(2); print(to_u8(255) + to_u8(1));'],
] as const) {
  test(`alpha.5 diagnostic ${code} is atomic and a fresh Worker recovers`, async ({ page }) => {
    await page.goto('./#code=' + encodeURIComponent(source));
    await page.getByRole('button', { name: 'Run code' }).click();
    await expect(page.locator('.error-title')).toContainText(code, { timeout: 30_000 });
    await expect(page.locator('.stdout')).toHaveCount(0);
    await expect(page.locator('.stderr')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Run code' })).toBeEnabled();
    await page.goto('./#code=' + encodeURIComponent('print(to_u128(42));'));
    await page.getByRole('button', { name: 'Run code' }).click();
    await expect(page.locator('.stdout')).toHaveText('42\n', { timeout: 30_000 });
    await expect(page.locator('.error-panel')).toHaveCount(0);
  });
}
