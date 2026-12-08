import { expect, test } from '@playwright/test';
import { loadExample } from './support/example-switch';

test('cancelling a snapshot switch keeps the challenge; accepting clears the old challenge', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Project library', exact: true }).click();
  const library = page.getByRole('region', { name: 'Local project library' });
  await library.getByLabel('New snapshot name').fill('Independent code');
  await library.getByRole('button', { name: 'Save named snapshot' }).click();
  await library.getByRole('button', { name: /Independent code.*1 files/ }).click();
  const openSnapshot = library.getByRole('button', { name: 'Open saved snapshot' });

  await page.getByRole('button', { name: 'Learning challenges', exact: true }).click();
  const challenge = page.getByRole('region', { name: 'Learning challenges' });
  await challenge.getByLabel('Choose challenge').selectOption('echo-name');
  page.once('dialog', dialog => dialog.accept());
  await challenge.getByRole('button', { name: 'Load starter' }).click();
  const active = challenge.getByText(/Active challenge: Echo a name/);
  await expect(active).toBeVisible();
  page.once('dialog', dialog => dialog.dismiss());
  await openSnapshot.click();
  await expect(active).toBeVisible();
  await expect(challenge.getByRole('button', { name: 'Run challenge cases' })).toBeEnabled();

  page.once('dialog', dialog => dialog.accept());
  await openSnapshot.click();
  await expect(page.locator('.notice')).toContainText('Opened a copy of the named snapshot');
  await expect(active).toHaveCount(0);
  await expect(challenge.getByRole('button', { name: 'Run challenge cases' })).toHaveCount(0);
  await expect(challenge.getByRole('button', { name: 'Load starter' })).toBeEnabled();
});

test('accepted changed preset clears old transcript and capture until a new explicit Run', async ({ page }) => {
  await page.goto('./#code=' + encodeURIComponent('print(read_line());'));
  const input = page.getByRole('textbox', { name: 'Program input (stdin)' });
  const toggle = page.getByRole('button', { name: 'Input presets', exact: true });
  const panel = page.getByRole('region', { name: 'Buffered input presets' });

  await input.fill('next input\n');
  await toggle.click();
  await panel.getByRole('button', { name: 'Capture current input' }).click();
  await panel.getByRole('button', { name: 'Close input presets' }).click();
  await input.fill('old input\n');
  await page.getByRole('button', { name: 'Test cases', exact: true }).click();
  const capture = page.getByRole('button', { name: 'Preview last Run as test case' });
  await page.getByRole('button', { name: 'Run code' }).click();
  await expect(page.locator('.stdout')).toHaveText('old input\n', { timeout: 30_000 });
  await expect(capture).toBeEnabled();

  await toggle.click();
  page.once('dialog', dialog => dialog.dismiss());
  await panel.getByRole('button', { name: 'Load into Run input' }).click();
  await expect(input).toHaveValue('old input\n');
  await expect(page.locator('.stdout')).toHaveText('old input\n');
  await expect(capture).toBeEnabled();

  page.once('dialog', dialog => dialog.accept());
  await panel.getByRole('button', { name: 'Load into Run input' }).click();
  await expect(input).toHaveValue('next input\n');
  await expect(page.locator('.stdout')).toHaveCount(0);
  await expect(capture).toBeDisabled();

  await page.getByRole('button', { name: 'Run code' }).click();
  await expect(page.locator('.stdout')).toHaveText('next input\n', { timeout: 30_000 });
  await expect(capture).toBeEnabled();

  // The same preset, including its prompt mode, is an exact no-op.
  await toggle.click();
  page.once('dialog', dialog => dialog.accept());
  await panel.getByRole('button', { name: 'Load into Run input' }).click();
  await expect(panel).not.toBeVisible();
  await expect(page.locator('.stdout')).toHaveText('next input\n');
  await expect(capture).toBeEnabled();
});

test('late output history cannot navigate an old diagnostic into a replacement workspace', async ({ page }) => {
  const historyChunk = /\/assets\/run-history-[^/]+\.js$/;
  let openGate!: () => void;
  const gate = new Promise<void>(resolve => { openGate = resolve; });
  await page.route(historyChunk, async route => {
    await gate;
    await route.continue();
  });
  try {
    await page.goto('./');
    await loadExample(page, /Import a module/);
    await page.getByRole('tab', { name: /math.srp/ }).click();
    const editor = page.locator('.monaco-editor textarea.inputarea');
    await editor.focus();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.insertText('pub pure funcra twice(n: integer) -> integer { return missing; }');
    await page.getByRole('tab', { name: /main.srp/ }).click();
    const requested = page.waitForRequest(historyChunk);
    await page.getByRole('button', { name: 'Check code' }).click();
    await expect(page.getByRole('button', { name: 'Go to error in math.srp' })).toBeVisible({ timeout: 30_000 });
    await requested;

    page.once('dialog', dialog => dialog.accept());
    await page.locator('input[aria-label="Import project JSON"]')
      .setInputFiles('tests/fixtures/temporary-project.json');
    await expect(page.locator('.monaco-editor .view-lines')).toContainText('temporary');
    await expect(page.getByRole('tab', { name: /math.srp/ })).toHaveCount(0);

    const loaded = page.waitForEvent('requestfinished', { predicate: request => historyChunk.test(request.url()) });
    openGate();
    await loaded;
    // Subsequent async continuation and React rendering settle before inspection.
    await page.evaluate(() => new Promise<void>(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }));
    await expect(page.getByRole('tab', { name: /main.srp/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.monaco-editor .view-lines')).toContainText('temporary');
    await expect(page.locator('.error-panel')).toHaveCount(0);
  } finally {
    openGate();
  }
});
