import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { unzipStored } from '../../src/export/zip';
import { createAudit, expect, openPage, openWithNewVault, test, TEST_PASSPHRASE } from './fixtures';

const VECTOR = 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H';

async function addFinding(page: Page, title: string, vector = '') {
  await page.getByRole('button', { name: '+ New vulnerability' }).click();
  await page.getByLabel('Title', { exact: true }).fill(title);
  if (vector) {
    await page.getByLabel('Set from a vector string').fill(vector);
    await page.getByRole('button', { name: 'Apply' }).click();
  }
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
}

const reportSlides = (page: Page) => page.getByRole('list', { name: 'Report slides' });

test.beforeEach(async ({ page }) => {
  await openWithNewVault(page);
  await createAudit(page, 'ACME');
});

test('validates and deletes several vulnerabilities at once, and names those not ready', async ({
  page,
}) => {
  await addFinding(page, 'SQL injection', VECTOR);
  await openPage(page, 'Vulnerabilities');
  await addFinding(page, 'Not scored yet');
  await openPage(page, 'Vulnerabilities');

  await page.getByRole('checkbox', { name: 'Select every vulnerability shown' }).check();
  await expect(page.getByText('2 selected')).toBeVisible();
  await page.getByRole('button', { name: 'Validate', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'validated.' })).toHaveText(
    '1 vulnerability validated. Not ready to validate (title or CVSS missing): VLN.02.',
  );
  await expect(page.getByTestId('row-VLN.01')).toContainText('Validated');
  await expect(page.getByTestId('row-VLN.02')).toContainText('Draft');

  await page.getByRole('checkbox', { name: 'Select VLN.02' }).check();
  await page.getByRole('button', { name: 'Delete…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByTestId('row-VLN.02')).toHaveCount(0);
  await expect(page.getByTestId('row-VLN.01')).toBeVisible();
});

test('the preview, the Report page and the file show the same slide, retest included, never the notes', async ({
  page,
}) => {
  await addFinding(page, 'SQL injection', VECTOR);
  await page.getByLabel('Status').selectOption('validated');
  await page.getByLabel('Retest', { exact: true }).selectOption('partial');
  await page.getByLabel('Retest date').fill('2026-11-03');
  await page.getByLabel('What was checked').fill('Login fixed, search still injectable.');
  await page
    .getByRole('textbox', { name: 'Private notes' })
    .fill('Client said: do not mention Bob');
  const preview = page.getByRole('img', { name: /^Slide preview of/ });
  await expect(preview).toContainText('Partially fixed');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  const shown = await preview.textContent();

  await openPage(page, 'Report');
  await reportSlides(page)
    .getByRole('button', { name: /VLN\.01/ })
    .click();
  expect(await page.getByTestId('report-slide').getByRole('img').textContent()).toBe(shown);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export report (.pptx)' }).click(),
  ]);
  const files = unzipStored(readFileSync(await download.path()));
  const xml = [...files.values()].map((b) => new TextDecoder().decode(b)).join('');
  expect(xml).toContain('Partially fixed');
  expect(xml).not.toContain('Bob');
});

test('language and footer belong to the audit; the report moves with the keyboard', async ({
  page,
}) => {
  await openPage(page, 'Audit details');
  await page.getByLabel('Report language').selectOption('fr');
  await page.getByLabel('Footer text').fill('Diffusion restreinte');
  await page.getByLabel('Repeat the agenda before each section').uncheck();
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  await openPage(page, 'Report');
  await expect(page.getByTestId('report-slide')).toContainText('Rapport');
  await expect(reportSlides(page).getByRole('img', { name: 'Slide 2' })).toContainText(
    'Diffusion restreinte',
  );
  await reportSlides(page).getByRole('button').first().press('ArrowRight');
  await expect(page.getByText(/^Slide 2 of \d+$/)).toBeVisible();

  // Another audit still follows the template.
  await createAudit(page, 'Globex');
  await openPage(page, 'Report');
  await expect(page.getByTestId('report-slide')).not.toContainText('Rapport');
});

test('Lock saves what is being typed, then asks for the passphrase', async ({ page }) => {
  await openPage(page, 'Audit details');
  await page.getByLabel('Client', { exact: true }).fill('ACME Corp');
  await page.getByRole('button', { name: 'Lock' }).click();
  await page.getByLabel('Passphrase').fill(TEST_PASSPHRASE);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByLabel('Client', { exact: true })).toHaveValue('ACME Corp');
});

test('a write-up goes to the library and comes back as a draft in another audit', async ({
  page,
}) => {
  await addFinding(page, 'SMB signing not required', VECTOR);
  await page.getByRole('button', { name: 'Save to library…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByRole('dialog')).toBeHidden();

  await createAudit(page, 'Globex');
  await page.getByRole('button', { name: 'From the library…' }).click();
  const picker = page.getByRole('dialog');
  await picker.getByRole('checkbox', { name: /SMB signing/ }).check();
  await picker.getByRole('button', { name: /^Add|^Create/ }).click();
  await expect(page.getByTestId('row-VLN.01')).toContainText('SMB signing not required');
  await expect(page.getByTestId('row-VLN.01')).toContainText('Draft');
});

test('Lock warns when the last changes could not be saved', async ({ page }) => {
  await openPage(page, 'Audit details');
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await page.getByLabel('Client', { exact: true }).fill('ACME Corp');
  await expect(page.getByTestId('save-status')).toContainText('Could not save');
  await page.getByRole('button', { name: 'Lock' }).click();
  const dialog = page.getByRole('dialog', { name: 'Lock without saving?' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('Client', { exact: true })).toHaveValue('ACME Corp');
});

test('Lock saves a template change made just before', async ({ page }) => {
  await openPage(page, 'Settings');
  await page.getByRole('link', { name: 'Report template' }).click();
  await page.getByLabel('Default footer text').fill('Restricted');
  await page.getByRole('button', { name: 'Lock' }).click();
  await page.getByLabel('Passphrase').fill(TEST_PASSPHRASE);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByLabel('Default footer text')).toHaveValue('Restricted');
});
