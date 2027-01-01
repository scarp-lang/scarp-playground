import { expect, test } from '@playwright/test';
import { loadExample } from './support/example-switch';

test('safe division verifies and runs with default and zero denominators', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('link', { name: /Desktop compiler releases/ }))
    .toHaveAttribute('href', 'https://github.com/scarp-lang/scarp/releases');
  await loadExample(page, 'Safe integer division');
  const input = page.getByRole('textbox', { name: 'Program input (stdin)' });
  await expect(input).toHaveValue('20\n4\n');

  const output = page.locator('.stdout');
  await page.getByRole('button', { name: 'Verify code' }).click();
  await expect(page.locator('.terminal-output')).toContainText('Static verification passed', { timeout: 30_000 });
  await expect(output).toHaveCount(0);

  const run = page.getByRole('button', { name: 'Run code' });
  await run.click();
  await expect(output).toHaveText(/Denominator: 5\s*$/);

  await input.fill('20\n0\n');
  await run.click();
  await expect(output).toHaveText(/Cannot divide by zero\.\s*$/);
  await expect(page.locator('.result-status.success')).toBeVisible();
});
