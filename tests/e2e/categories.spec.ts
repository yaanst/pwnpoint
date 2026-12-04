import type { Page } from '@playwright/test';
import { expect, openWithNewVault, test, createAudit } from './fixtures';

const refs = (page: Page) => page.locator('tbody tr td.ref');

async function newFinding(page: Page, category: string, title: string) {
  if (category) {
    await page.getByLabel('New vulnerability in a category').click();
    await page.getByRole('button', { name: new RegExp(`^VLN\\.${category} `) }).click();
  } else {
    await page.getByRole('button', { name: '+ New vulnerability' }).click();
  }
  await page.getByLabel('Title', { exact: true }).fill(title);
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  await page.getByRole('link', { name: '← Vulnerabilities' }).click();
}

test.beforeEach(async ({ page }) => {
  await openWithNewVault(page);
  await createAudit(page, 'ACME');
});

test('the category menu of "+ New vulnerability" closes with Escape', async ({ page }) => {
  const toggle = page.getByLabel('New vulnerability in a category');
  const net = page.getByRole('button', { name: /^VLN\.NET / });
  await toggle.click();
  await expect(net).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(net).toBeHidden();
  await toggle.click();
  await page.getByRole('heading', { name: 'Vulnerabilities', level: 2 }).click(); // outside
  await expect(net).toBeHidden();
});

test('numbers each category on its own and filters by category', async ({ page }) => {
  await newFinding(page, '', 'Default credentials');
  await newFinding(page, 'NET', 'SMBv1 enabled');
  await newFinding(page, 'PHY', 'Unlocked server room');
  await newFinding(page, 'NET', 'Telnet exposed');
  // All score 0.0: same severity, so sorted by category (none first), then number.
  await expect(refs(page)).toHaveText(['VLN.01', 'VLN.NET.01', 'VLN.NET.02', 'VLN.PHY.01']);

  const filters = page.getByRole('search', { name: 'Filter vulnerabilities' });
  await filters.getByLabel('Category').selectOption('NET');
  await expect(refs(page)).toHaveText(['VLN.NET.01', 'VLN.NET.02']);
  await filters.getByLabel('Category').selectOption('-');
  await expect(refs(page)).toHaveText(['VLN.01']);
  await filters.getByLabel('Category').selectOption('');
  await page.getByLabel('Search').fill('vln.phy');
  await expect(refs(page)).toHaveText(['VLN.PHY.01']);
});

test('renumbers a vulnerability moved to another category, and shows it on the slide', async ({
  page,
}) => {
  await newFinding(page, '', 'Default credentials');
  await page.getByRole('link', { name: 'Default credentials' }).click();
  await expect(page.getByRole('heading', { name: 'VLN.01 Default credentials' })).toBeVisible();
  await page.getByLabel('Category', { exact: true }).selectOption('AD');
  await expect(page.getByTestId('category-status')).toHaveText(
    'Renumbered VLN.01 → VLN.AD.01. VLN.01 will not be reused.',
  );
  await expect(page.getByRole('heading', { name: /VLN\.AD\.01/ })).toBeVisible();
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  await expect(page.locator('svg text', { hasText: 'VLN.AD.01' }).first()).toBeAttached();

  // Back to no category before leaving: the old number comes back.
  await page.getByLabel('Category', { exact: true }).selectOption('');
  await expect(page.getByTestId('category-status')).toHaveText('Back to VLN.01.');
  await page.getByLabel('Category', { exact: true }).selectOption('WEB');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  await page.getByRole('link', { name: '← Vulnerabilities' }).click();
  await expect(refs(page)).toHaveText(['VLN.WEB.01']);
  await newFinding(page, '', 'Next one');
  await expect(refs(page)).toHaveText(['VLN.02', 'VLN.WEB.01']);
});

test("adds the project's own categories and removes unused ones", async ({ page }) => {
  await page.getByRole('button', { name: 'Categories…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Vulnerability categories' });
  await expect(dialog.getByRole('row')).toHaveCount(9); // header + 8 built-in
  await dialog.getByLabel('Code').fill('cloud');
  await dialog.getByLabel('Name').fill('Cloud services');
  await dialog.getByRole('button', { name: 'Add' }).click();
  await expect(dialog.getByRole('status')).toHaveText('CLOUD added.');
  await dialog.getByLabel('Code').fill('NET');
  await dialog.getByLabel('Name').fill('Again');
  await dialog.getByRole('button', { name: 'Add' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('NET already exists.');
  await dialog.getByRole('button', { name: 'Close' }).click();

  await newFinding(page, 'CLOUD', 'Public S3 bucket');
  await expect(refs(page)).toHaveText(['VLN.CLOUD.01']);

  await page.getByRole('button', { name: 'Categories…' }).click();
  await dialog.getByRole('button', { name: 'Remove category CLOUD' }).click();
  await expect(dialog.getByRole('alert')).toHaveText(
    'Vulnerabilities use CLOUD: move them to another category first.',
  );
});
