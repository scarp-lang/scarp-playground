import { expect, test } from '@playwright/test';

const canonical = 'https://scarp-lang.github.io/scarp-playground/';

test.describe('static Playground landing page', () => {
  test.use({ javaScriptEnabled: false });

  test('preserves project identity and links without the editor', async ({ page }) => {
    const response = await page.goto('./');
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(/\/scarp-playground\/$/);
    await expect(page).toHaveTitle('Scarp Playground · Try the Scarp Programming Language');
    const canonicalLink = page.locator('link[rel="canonical"]');
    await expect(canonicalLink).toHaveCount(1);
    await expect(canonicalLink).toHaveAttribute('href', canonical);
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', canonical);
    const descriptions = await Promise.all(
      ['meta[name="description"]', 'meta[property="og:description"]', 'meta[name="twitter:description"]']
        .map((selector) => page.locator(selector).getAttribute('content')),
    );
    expect(descriptions[0]).toContain('experimental');
    expect(new Set(descriptions).size).toBe(1);

    const main = page.getByRole('main', { name: 'Scarp Playground' });
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(main).toContainText('does not generate native executables');
    await expect(main.getByText(/The editor needs JavaScript and WebAssembly/)).toBeVisible();
    const resources = main.getByRole('navigation', { name: 'Scarp learning resources' });
    await expect(resources.getByRole('link', { name: 'Scarp documentation' })).toHaveAttribute(
      'href',
      'https://scarp-lang.github.io/scarp-docs/',
    );
    await expect(resources.getByRole('link', { name: 'Scarp by Example' })).toHaveAttribute(
      'href',
      'https://scarp-lang.github.io/scarp-by-example/',
    );
    await expect(resources.getByRole('link', { name: 'Playground source code' })).toHaveAttribute(
      'href',
      'https://github.com/scarp-lang/scarp-playground',
    );
  });
});

test('replaces static fallback when the interactive app mounts', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1, name: 'Code. Run. Learn.' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.getByRole('navigation', { name: 'Scarp learning resources' })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Project links' })).toBeVisible();
});
