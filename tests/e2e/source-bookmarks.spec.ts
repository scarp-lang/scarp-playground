import { expect, test } from '@playwright/test';

async function goToLocation(page: import('@playwright/test').Page, target: string) {
  await page.getByRole('button', { name: 'Go to line' }).click();
  const dialog = page.getByRole('dialog', { name: 'Quick open Scarp file' });
  const input = dialog.getByRole('combobox', { name: 'Find .srp file' });
  await input.fill(target);
  await input.press('Enter');
  await expect(dialog).toHaveCount(0);
}

test('bookmarks current Monaco cursor, renames and deletes a source location', async ({ page }) => {
  const program = 'print("first");\nprint("second");\nprint("third");\n';
  await page.goto('./#code=' + encodeURIComponent(program));
  await expect(page.locator('.monaco-editor textarea.inputarea')).toBeAttached();
  await goToLocation(page, ':2:7');
  await page.getByRole('button', { name: 'Bookmarks', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Source bookmarks and navigation' });
  await expect(panel).toBeVisible();
  await panel.getByLabel('Optional bookmark name').fill('Output location');
  await panel.getByRole('button', { name: 'Add at cursor' }).click();
  await expect(panel.getByRole('button', { name: /Open bookmark Output location at main.srp line 2 column 7/ }))
    .toBeVisible();
  await panel.getByRole('textbox', { name: 'Rename bookmark 1' }).fill('Second statement');
  await panel.getByRole('button', { name: 'Save name' }).click();
  await expect(panel.getByRole('button', { name: /Open bookmark Second statement/ })).toBeVisible();
  await panel.getByRole('button', { name: 'Delete bookmark Second statement' }).click();
  await expect(panel.getByText('No bookmarks yet. Place the editor cursor on a line and select Add at cursor.'))
    .toBeVisible();
});

test('Back and Forward restore navigated source locations', async ({ page }) => {
  const program = 'print("first");\nprint("second");\nprint("third");\n';
  await page.goto('./#code=' + encodeURIComponent(program));
  await expect(page.locator('.monaco-editor textarea.inputarea')).toBeAttached();
  await goToLocation(page, ':2:1');
  await goToLocation(page, ':3:1');
  const back = page.getByRole('button', { name: 'Navigate backward' }).first();
  const forward = page.getByRole('button', { name: 'Navigate forward' }).first();
  await expect(back).toBeEnabled();
  await back.click();
  await expect(forward).toBeEnabled();
  await forward.click();
  await page.getByRole('button', { name: 'Bookmarks', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Source bookmarks and navigation' });
  await expect(panel.getByText(/previous location\(s\)/)).toBeVisible();
});

test('session bookmarks never persist to browser storage or a shared URL', async ({ page }) => {
  await page.goto('./#code=' + encodeURIComponent('print("hello");\n'));
  await expect(page.locator('.monaco-editor textarea.inputarea')).toBeAttached();
  await page.getByRole('button', { name: 'Bookmarks', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Source bookmarks and navigation' });
  await panel.getByRole('button', { name: 'Add at cursor' }).click();
  await expect(panel.getByRole('button', { name: /Open bookmark main.srp:1/ })).toBeVisible();
  const before = await page.evaluate(() => ({
    hash: window.location.hash,
    local: Object.keys(window.localStorage).join(','),
  }));
  expect(before.hash).not.toContain('bookmark');
  expect(before.local).not.toContain('bookmark');
  await page.reload();
  await page.getByRole('button', { name: 'Bookmarks', exact: true }).click();
  await expect(panel.getByText('No bookmarks yet. Place the editor cursor on a line and select Add at cursor.'))
    .toBeVisible();
});

test('bookmark tool is accessible in the command palette on narrow screens', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('./');
  await page.keyboard.press('Control+Shift+P');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByRole('combobox', { name: 'Search commands' }).fill('Source bookmarks');
  await palette.getByRole('option', { name: /Source bookmarks/ }).click();
  await expect(page.getByRole('region', { name: 'Source bookmarks and navigation' })).toBeVisible();
  const width = await page.locator('body').evaluate(element => element.scrollWidth);
  expect(width).toBeLessThanOrEqual(375);
});

test('does not transfer an unsaved name when a bookmark ID is reused', async ({ page }) => {
  await page.goto('./#code=' + encodeURIComponent('print("first");\nprint("second");\n'));
  await expect(page.locator('.monaco-editor textarea.inputarea')).toBeAttached();
  await goToLocation(page, ':2:1');
  await page.getByRole('button', { name: 'Bookmarks', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Source bookmarks and navigation' });
  const name = panel.getByLabel('Optional bookmark name');
  const add = panel.getByRole('button', { name: 'Add at cursor' });
  const draft = panel.getByRole('textbox', { name: 'Rename bookmark 1' });
  const save = panel.getByRole('button', { name: 'Save name' });

  await name.fill('Before deleting');
  await add.click();
  await draft.fill('Unsaved draft from deleted bookmark');
  await panel.getByRole('button', { name: 'Delete bookmark Before deleting' }).click();
  await expect(draft).toHaveCount(0);
  await name.fill('After deleting');
  await add.click();
  await expect(draft).toHaveValue('After deleting');
  await expect(save).toBeDisabled();

  await draft.fill('Unsaved draft from cleared bookmark');
  page.once('dialog', dialog => dialog.accept());
  await panel.getByRole('button', { name: 'Clear session bookmarks' }).click();
  await expect(draft).toHaveCount(0);
  await name.fill('After clearing');
  await add.click();
  await expect(draft).toHaveValue('After clearing');
  await expect(save).toBeDisabled();

  // Reusing the editor and Run does not change the source or saved location.
  await page.getByRole('button', { name: 'Run code' }).click();
  await expect(page.locator('.stdout')).toHaveText('first\nsecond\n', { timeout: 30_000 });
  await expect(panel.getByRole('button', { name: /Open bookmark After clearing at main.srp line 2 column 1/ }))
    .toBeVisible();
});

test('prunes an unsaved name with an orphaned position but preserves other drafts', async ({ page }) => {
  await page.goto('./#code=' + encodeURIComponent('print("first");\nprint("second");\n'));
  const editor = page.locator('.monaco-editor textarea.inputarea');
  await expect(editor).toBeAttached();
  await goToLocation(page, ':1:1');
  await page.getByRole('button', { name: 'Bookmarks', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Source bookmarks and navigation' });
  const label = panel.getByLabel('Optional bookmark name');
  const add = panel.getByRole('button', { name: 'Add at cursor' });
  await label.fill('Keep me');
  await add.click();
  const survivor = panel.getByRole('textbox', { name: 'Rename bookmark 1' });
  await survivor.fill('Draft that should survive');
  await goToLocation(page, ':2:1');
  await label.fill('Old second location');
  await add.click();
  const orphan = panel.getByRole('textbox', { name: 'Rename bookmark 2' });
  await orphan.fill('Draft from orphaned bookmark');

  await editor.focus();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText('print("replacement");');
  await expect(orphan).toHaveCount(0);
  await expect(survivor).toHaveValue('Draft that should survive');
  await goToLocation(page, ':1:7');
  await label.fill('Replacement location');
  await add.click();
  await expect(orphan).toHaveValue('Replacement location');
  await expect(survivor).toHaveValue('Draft that should survive');
});
