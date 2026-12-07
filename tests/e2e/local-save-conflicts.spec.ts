import { expect, test, type Page } from '@playwright/test';

const key = 'scarp-playground-workspace-v1';

async function edit(page: Page, source: string) {
  const editor = page.locator('.monaco-editor textarea.inputarea');
  await expect(editor).toBeAttached({ timeout: 30_000 });
  await editor.focus();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(source);
}

test('a newer tab saves its draft without losing the older tab’s open code', async ({ page, context }) => {
  await page.goto('./');
  await edit(page, 'print("older tab original");');
  await page.getByRole('button', { name: 'Save locally' }).click();
  const newer = await context.newPage();
  await newer.goto('./');
  await edit(newer, 'print("newer tab");');
  await expect.poll(() => newer.evaluate(key => localStorage.getItem(key), key)).toContain('newer tab');

  await expect(page.getByTestId('session-save-status')).toContainText('Unsaved work');
  await expect(page.locator('.monaco-editor .view-lines')).toContainText('older tab original');
  await edit(page, 'print("older tab kept");');
  await expect(page.locator('.monaco-editor .view-lines')).toContainText('older tab kept');
  const result = await page.evaluate(key => ({
    allowed: window.dispatchEvent(new Event('beforeunload', { cancelable: true })),
    stored: localStorage.getItem(key),
  }), key);
  expect(result.allowed).toBe(false);
  expect(result.stored).toContain('newer tab');
  expect(result.stored).not.toContain('older tab kept');

  const prompt = page.waitForEvent('dialog');
  const click = page.getByRole('button', { name: 'Save locally' }).click();
  const dialog = await prompt;
  expect(dialog.message()).toContain('Replace the saved browser workspace');
  await dialog.dismiss();
  await click;
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(result.stored);

  page.once('dialog', dialog => void dialog.accept());
  await page.getByRole('button', { name: 'Save locally' }).click();
  await expect(page.getByTestId('session-save-status')).toHaveText('Saved locally');
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toContain('older tab kept');
});

test('forgetting a browser copy in one tab does not let another tab resurrect it', async ({ page, context }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Save locally' }).click();
  const other = await context.newPage();
  await other.goto('./');
  await expect(other.getByRole('button', { name: 'Forget saved copy' })).toBeVisible();

  page.once('dialog', dialog => void dialog.accept());
  await page.getByRole('button', { name: 'Forget saved copy' }).click();
  await expect(other.getByTestId('session-save-status')).toContainText('Unsaved work');
  await edit(other, 'print("not resurrected");');
  const result = await other.evaluate(key => ({
    allowed: window.dispatchEvent(new Event('beforeunload', { cancelable: true })),
    stored: localStorage.getItem(key),
  }), key);
  expect(result.allowed).toBe(false);
  expect(result.stored).toBeNull();
});

test('navigation checks the saved source even before a storage event arrives', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Save locally' }).click();
  await edit(page, 'print("my pending changes");');

  const prompt = page.waitForEvent('dialog');
  const navigate = page.evaluate(key => {
    const copy = JSON.parse(localStorage.getItem(key)!);
    copy.workspace.files[copy.workspace.entry] = 'print("external changes");';
    // A write from this page does not emit a storage event to itself. This
    // reproduces a tab guarding navigation before notification delivery.
    localStorage.setItem(key, JSON.stringify(copy));
    window.location.hash = '#code=' + encodeURIComponent('print("share");');
  }, key);
  const dialog = await prompt;
  expect(dialog.message()).toContain('Unsaved code or program input');
  await dialog.dismiss();
  await navigate;
  await expect(page).toHaveURL(/\/scarp-playground\/$/);
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toContain('external changes');
  await expect(page.locator('.monaco-editor .view-lines')).toContainText('my pending changes');
});
