import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, openPage, openWithNewVault, test } from './fixtures';

const AXE_SOURCE = readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);

/** WCAG 2.1 A and AA rules, as in a11y.spec.ts. */
async function axe(page: Page, where: string) {
  // Chromium only: a full axe run crashes the page process of Playwright's Firefox (a11y.spec.ts).
  if (page.context().browser()?.browserType().name() === 'firefox') return;
  await page.evaluate(AXE_SOURCE);
  const violations = await page.evaluate(async () => {
    const { axe } = window as unknown as {
      axe: {
        run: (
          c: unknown,
          o: unknown,
        ) => Promise<{ violations: { id: string; nodes: { target: string[] }[] }[] }>;
      };
    };
    const r = await axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  });
  expect(violations, where).toEqual([]);
}

const openLibrary = async (page: Page) => {
  await openPage(page, 'Library');
  await expect(page.getByRole('heading', { name: 'Library', level: 2 })).toBeVisible();
};

for (const colorScheme of ['light', 'dark'] as const) {
  test(`library: write, search, delete, export and import (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await openWithNewVault(page);
    await openLibrary(page);
    await axe(page, 'empty library');

    await page.getByRole('button', { name: 'Add starter entries' }).click();
    await expect(page.getByText('12 library entries added.')).toBeVisible();
    await axe(page, 'library');

    // A new entry, edited and saved by itself.
    await page.getByRole('button', { name: '+ New entry' }).click();
    await page.getByLabel('Title', { exact: true }).fill('Énumération de comptes');
    await page.getByLabel('Language').selectOption('fr');
    await page
      .getByLabel('Set from a vector string')
      .fill('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N');
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
    await axe(page, 'library entry');
    await page.getByRole('link', { name: '← Library' }).click();

    // Search without accents.
    await page.getByLabel('Search').fill('enumeration');
    const rows = page.locator('tbody tr');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('Medium');
    await expect(rows).toContainText('French');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Export…' }).click(),
    ]);
    const exported = readFileSync(await download.path());

    await page.getByRole('button', { name: 'Delete Énumération de comptes' }).click();
    await axe(page, 'delete dialog');
    await page.getByRole('button', { name: 'Delete entry' }).click();
    await expect(page.getByText('“Énumération de comptes” deleted.')).toBeVisible();
    await page.getByLabel('Search').fill('');
    await expect(rows).toHaveCount(12);

    const file = page.getByTestId('library-file');
    await file.setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: exported });
    await expect(page.getByText('1 library entry added, 12 already up to date.')).toBeVisible();
    await expect(rows).toHaveCount(13);

    await file.setInputFiles({
      name: 'bad.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{}'),
    });
    await expect(page.getByRole('alert')).toContainText('This is not a PwnPoint library file.');
  });
}
