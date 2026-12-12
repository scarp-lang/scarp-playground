import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('offers honest legacy refusal and keeps the full bounded output behind the preview', async ({ page }) => {
  await page.route('**/compiler/scarp-managed-proof.wasm', route => route.abort());
  await page.goto('./#code=' + encodeURIComponent('repeat 1000 as index { print("नमस्ते 🧪"); }'));
  await page.getByText('Output management', { exact: true }).click();
  await page.getByRole('button', { name: 'Generate & Download TXT' }).click();
  await expect(page.locator('.notice')).toContainText('No program was started and no file was selected');
  await expect(page.locator('.stdout')).toHaveCount(0);
  await page.getByRole('button', { name: 'Display limited output' }).click();
  await expect(page.locator('.terminal-output')).toContainText('200 of 1000 lines', { timeout: 30_000 });
  expect(await page.locator('.stdout').textContent()).toBe('नमस्ते 🧪\n'.repeat(200));
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download result' }).click();
  expect(await readFile(await (await pending).path(), 'utf8')).toBe('नमस्ते 🧪\n'.repeat(1000));
});

test('unsupported direct file saving refuses a large capture without replacing it', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { configurable: true, value: undefined });
  });
  await page.goto('./#code=' + encodeURIComponent('print(text_repeat("é", 34000));'));
  await page.getByRole('button', { name: 'Run code' }).click();
  await expect(page.locator('.terminal-output')).toContainText('16384 of 68001 UTF-8 bytes', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Download result' }).click();
  await expect(page.locator('.notice')).toContainText('No download started');
  await expect(page.locator('.result-status.success')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy result' })).toBeEnabled();
});

test('large buffered save uses an awaited writer and aborts without closing on cancellation', async ({ page }) => {
  await page.addInitScript(() => {
    const stats = { picker: 0, writes: 0, aborts: 0, closes: 0 };
    document.addEventListener('DOMContentLoaded', () => {
      const node = document.createElement('output');
      node.id = 'ioms-test-writer';
      document.body.append(node);
    });
    const publish = () => {
      const node = document.getElementById('ioms-test-writer');
      if (node) node.textContent = JSON.stringify(stats);
    };
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async () => {
        stats.picker++;
        publish();
        let rejectWrite: (error: DOMException) => void;
        return { createWritable: async () => ({
          write: () => new Promise<void>((_, reject) => {
            rejectWrite = reject;
            stats.writes++;
            publish();
          }),
          close: async () => { stats.closes++; publish(); },
          abort: async () => {
            stats.aborts++;
            publish();
            rejectWrite?.(new DOMException('cancelled', 'AbortError'));
          },
        }) };
      },
    });
  });
  await page.goto('./#code=' + encodeURIComponent('print(text_repeat("é", 34000));'));
  await page.getByRole('button', { name: 'Run code' }).click();
  await expect(page.locator('.result-status.success')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Download result' }).click();
  await expect(page.locator('#ioms-test-writer')).toHaveText('{"picker":1,"writes":1,"aborts":0,"closes":0}');
  await page.getByRole('button', { name: 'Cancel save' }).click();
  await expect(page.locator('#ioms-test-writer')).toHaveText('{"picker":1,"writes":1,"aborts":1,"closes":0}');
  await expect(page.locator('.notice')).toContainText('Save cancelled');
  await expect(page.locator('.result-status.success')).toBeVisible();
});

test('a billion bounded output attempts and large no-print computation cannot look completed', async ({ page }) => {
  for (const [source, error] of [
    ['repeat 1000000000 as index { repeat 2 as inner { print("x"); } }', 'E0018'],
    ['var n = 0; while n < 1000000 { n += 1; }', 'E0017'],
    ['var n = 0; while true { n += 1; }', 'E0017'],
  ]) {
    await page.goto('./#code=' + encodeURIComponent(source));
    await page.getByRole('button', { name: 'Run code' }).click();
    await expect(page.locator('.error-title')).toContainText(error, { timeout: 30_000 });
    await expect(page.locator('.stdout')).toHaveCount(0);
    await expect(page.locator('.result-status.success')).toHaveCount(0);
  }
});

test('a near-mebibyte capture previews safely and the snapshot quota still rejects excess', async ({ page }) => {
  await page.goto('./#code=' + encodeURIComponent(
    'bind chunk = text_repeat("x", 32000); repeat 32 as index { print(chunk); }',
  ));
  await page.getByRole('button', { name: 'Run code' }).click();
  await expect(page.locator('.terminal-output')).toContainText('16384 of 1024032 UTF-8 bytes', { timeout: 30_000 });
  await expect(page.locator('.result-status.success')).toBeVisible();
  expect((await page.locator('.stdout').textContent())?.length).toBe(16384);

  // The compiler's snapshot storage includes overhead, so nominal emitted
  // bytes equal to the ceiling need not fit. Keep the actual diagnostic.
  await page.goto('./#code=' + encodeURIComponent(
    'bind chunk = text_repeat("x", 32767); repeat 32 as index { print(chunk); }',
  ));
  await page.getByRole('button', { name: 'Run code' }).click();
  await expect(page.locator('.error-title')).toContainText('E0029', { timeout: 30_000 });
  await expect(page.locator('.stdout')).toHaveCount(0);
});
