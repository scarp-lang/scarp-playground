import { loadExample } from './support/example-switch';
import { expect, test } from '@playwright/test';

test('sharing a full project restores modules and active tab without replacing a saved copy', async ({ page }) => {
  // Stub only the clipboard sink; the link parser and Rust WASM interpreter
  // remain real, ensuring no browser permissions or external service is needed.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          (window as Window & { __sharedProjectUrl?: string }).__sharedProjectUrl = text;
        },
      },
    });
  });

  await page.goto('./');
  await page.getByRole('button', { name: 'Save locally' }).click();
  await loadExample(page, /Import a module/);
  await page.getByRole('tab', { name: /math.srp/ }).click();
  await page.getByRole('button', { name: /Share/ }).click();
  await expect(page.locator('.notice')).toContainText('shareable project link');
  const sharedUrl = await page.evaluate(() =>
    (window as Window & { __sharedProjectUrl?: string }).__sharedProjectUrl);
  expect(sharedUrl).toContain('#project=');

  await page.goto(sharedUrl!);
  await expect(page.getByRole('tab', { name: /math.srp/ })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Run code' }).click();
  await expect(page.locator('.stdout')).toHaveText('42\n', { timeout: 30_000 });

  // Shared code must not silently replace the opt-in Hello World snapshot.
  await page.goto('./');
  await expect(page.getByRole('tab', { name: /math.srp/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Run code' }).click();
  await expect(page.locator('.stdout')).toHaveText('Hello from Scarp!\n', { timeout: 30_000 });
});

test('a same-document project fragment replaces only the temporary editor', async ({ page }) => {
  await page.goto('./');
  await loadExample(page, /Import a module/);
  const payload = {
    format: 'scarp-playground-workspace',
    version: 1,
    workspace: { entry: 'welcome.srp', files: { 'welcome.srp': 'print("From project URL");' } },
    activeFile: 'welcome.srp',
  };
  await page.evaluate((data) => {
    window.location.hash = '#project=' + encodeURIComponent(JSON.stringify(data));
  }, payload);
  await expect(page.getByRole('tab', { name: /welcome.srp/ }))
    .toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: /math.srp/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Run code' }).click();
  await expect(page.locator('.stdout')).toHaveText('From project URL\n', { timeout: 30_000 });
});

test('a compact Unicode project link opens, shares and runs the exact source', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          (window as Window & { __sharedProjectUrl?: string }).__sharedProjectUrl = text;
        },
      },
    });
  });
  await page.goto('./');
  // Build the wire fixture with Node's independent UTF-8/base64url APIs.
  const source = '// ' + 'नमस्ते 🌏'.repeat(220) + '\nprint("नमस्ते 🌏");';
  const project = {
    format: 'scarp-playground-workspace', version: 1,
    workspace: { entry: 'unicode.srp', files: { 'unicode.srp': source } },
    activeFile: 'unicode.srp',
  };
  const json = JSON.stringify(project);
  expect(encodeURIComponent(json).length).toBeGreaterThan(8192);
  const hash = '#project-b64=' + Buffer.from(json).toString('base64url');
  expect(hash.length).toBeLessThan(8192);
  await page.evaluate((fragment) => { window.location.hash = fragment; }, hash);
  await expect(page.getByRole('tab', { name: 'unicode.srp' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.stdout')).toHaveCount(0);

  await page.getByRole('button', { name: /Share/ }).click();
  await expect(page.locator('.notice')).toContainText('shareable project link');
  const copiedUrl = await page.evaluate(() =>
    (window as Window & { __sharedProjectUrl?: string }).__sharedProjectUrl);
  expect(copiedUrl?.length).toBeLessThan(8192);
  const copiedHash = new URL(copiedUrl!).hash;
  expect(copiedHash).toMatch(/^#project-b64=[A-Za-z0-9_-]+$/);
  expect(JSON.parse(Buffer.from(copiedHash.split('=')[1], 'base64url').toString('utf8')))
    .toEqual(project);

  await page.getByRole('button', { name: 'Run code' }).click();
  await expect(page.locator('.stdout')).toHaveText('नमस्ते 🌏\n', { timeout: 30_000 });
});
