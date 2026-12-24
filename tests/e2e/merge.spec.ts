import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createAudit, expect, openWithNewVault, test } from './fixtures';

/** Saves the audit without a passphrase through a plain download. */
async function saveAudit(page: Page): Promise<Buffer> {
  await page.getByRole('button', { name: /^Audit:/ }).click();
  await page
    .getByRole('group', { name: 'Audits' })
    .getByRole('button', { name: 'Save audit file…' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Save audit file' });
  await dialog.getByLabel('Encrypt the file with a passphrase').uncheck();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Save…' }).click(),
  ]);
  return readFileSync(await download.path());
}

async function addVulnerability(page: Page, title: string) {
  await page.getByRole('button', { name: '+ New vulnerability' }).click();
  await page.getByLabel('Title', { exact: true }).fill(title);
  await page.getByRole('link', { name: '← Vulnerabilities' }).click();
}

const open = (page: Page, buffer: Buffer) =>
  page
    .getByTestId('audit-file')
    .setInputFiles({ name: 'colleague.pwnp', mimeType: 'application/octet-stream', buffer });

test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  }),
);

test('two auditors work on the same audit, then merge their files', async ({ page, browser }) => {
  await openWithNewVault(page);
  await createAudit(page, 'ACME 2026');
  await addVulnerability(page, 'SQL injection');
  await addVulnerability(page, 'Open share');
  const start = await saveAudit(page);

  // The colleague renames one and adds another.
  const theirs = await browser.newContext({ acceptDownloads: true });
  const other = await theirs.newPage();
  await other.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  await openWithNewVault(other);
  await other.getByTestId('mission-file').setInputFiles({
    name: 'ACME.pwnp',
    mimeType: 'application/octet-stream',
    buffer: start,
  });
  await other.getByRole('dialog').getByRole('button', { name: 'Import' }).click();
  await other.getByRole('link', { name: 'Vulnerabilities' }).click();
  await other.getByRole('link', { name: 'SQL injection' }).click();
  await other.getByLabel('Title', { exact: true }).fill('Blind SQL injection');
  await other.getByRole('link', { name: '← Vulnerabilities' }).click();
  await addVulnerability(other, 'Default password');
  const file = await saveAudit(other);
  await theirs.close();

  // Meanwhile: one is deleted here, and another added with the same reference.
  await page.getByRole('checkbox', { name: 'Select VLN.02' }).check();
  await page.getByRole('button', { name: 'Delete…' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Delete/ })
    .click();
  await addVulnerability(page, 'Old TLS');

  await open(page, file);
  const dialog = page.getByRole('dialog', { name: 'Open colleague.pwnp' });
  await expect(dialog.getByRole('radio', { name: /^Merge the two versions/ })).toBeChecked();
  await dialog.getByRole('button', { name: 'Next: check the changes' }).click();
  const difference = dialog.getByRole('group', { name: 'VLN.01 SQL injection' });
  await expect(difference).toContainText('Different: title');
  await expect(difference.getByRole('radio', { name: /^The file/ })).toBeChecked();
  await expect(dialog).toContainText('VLN.03 → VLN.04 Default password');
  await dialog.getByRole('button', { name: 'Merge', exact: true }).click();

  await expect(page.getByTestId('row-VLN.01')).toContainText('Blind SQL injection');
  await expect(page.getByTestId('row-VLN.03')).toContainText('Old TLS');
  await expect(page.getByTestId('row-VLN.04')).toContainText('Default password');
  await expect(page.getByTestId('row-VLN.02')).toHaveCount(0);

  // Again: nothing new.
  await open(page, file);
  await dialog.getByRole('button', { name: 'Next: check the changes' }).click();
  await expect(dialog.getByRole('button', { name: 'Merge', exact: true })).toBeVisible();
  await expect(dialog).not.toContainText('Added (');
});

test('says when the audit is not in a file, and deletes an audit', async ({ page }) => {
  await openWithNewVault(page);
  await createAudit(page, 'ACME 2026');
  await addVulnerability(page, 'SQL injection');
  await page.getByRole('link', { name: 'Audit details' }).click();
  await expect(page.getByTestId('file-status')).toHaveText('Never saved to a file.');
  await saveAudit(page);
  await expect(page.getByTestId('file-status')).toHaveText('The audit file is up to date.');
  await page.getByLabel('Client', { exact: true }).fill('ACME');
  await expect(page.getByTestId('file-status')).toContainText('Changed since it was saved');

  await page.getByRole('button', { name: /^Audit:/ }).click();
  await page.getByRole('button', { name: 'Delete…' }).click();
  await page.getByRole('button', { name: 'Delete audit' }).click();
  await expect(page.getByRole('heading', { name: 'Start an audit' })).toBeVisible();
});
