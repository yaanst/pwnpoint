import type { Page } from '@playwright/test';
import { buildXlsx, templateSheets } from '../../src/import/testing';
import { openPage, expect, openWithNewVault, test } from './fixtures';

async function pickWorkbook(page: Page) {
  const bytes = await buildXlsx(templateSheets());
  await page.getByTestId('excel-file').setInputFiles({
    name: 'Technical summary.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(bytes),
  });
  return page.getByRole('dialog', { name: 'Import from Excel' });
}

const refs = (page: Page) => page.locator('tbody tr td.ref');

test('starts an audit from an Excel workbook, with the file references', async ({ page }) => {
  await openWithNewVault(page);
  const dialog = await pickWorkbook(page);
  await expect(dialog.getByLabel('What sheet Vulnerabilities holds')).toHaveValue('findings');
  await expect(dialog.getByLabel('What sheet Mapping holds')).toHaveValue('links');
  await expect(dialog.getByLabel('What sheet Summary holds')).toHaveValue('summary');
  await expect(dialog.getByLabel('New audit name', { exact: true })).toHaveValue(
    'Technical summary',
  );
  await dialog.getByLabel('New audit name', { exact: true }).fill('Example 2026');
  await dialog.getByRole('button', { name: 'Next: columns' }).click();

  await expect(dialog.getByLabel('PwnPoint field for column E (Reference)')).toHaveValue('ref');
  await dialog.getByRole('button', { name: 'Scenarios' }).click();
  await expect(dialog.getByLabel('PwnPoint field for column F (Exploitability)')).toHaveValue(
    'exploitability',
  );
  await dialog.getByRole('button', { name: 'Next: review' }).click();

  const counts = dialog.getByTestId('import-counts');
  await expect(counts).toContainText('4 vulnerabilities');
  await expect(counts).toContainText('2 scenarios');
  await expect(counts).toContainText('3 recommendations');
  await expect(dialog.getByTestId('import-order-warning')).toContainText('1 scenario flagged');
  await expect(dialog.getByTestId('import-problems')).toContainText(
    'Vulnerability VLN.05a: the file says Low, the CVSS vector gives Medium.',
  );
  await dialog.getByRole('button', { name: 'Import' }).click();
  await expect(dialog).toBeHidden();

  await expect(page.getByRole('button', { name: 'Audit: Example 2026' })).toBeVisible();
  await expect(
    page.getByText(/Imported 4 vulnerabilities, 2 scenarios and 3 recommendations/),
  ).toBeVisible();
  await expect(refs(page)).toHaveCount(4);
  await expect(page.getByTestId('row-VLN.05a')).toContainText('Draft');

  await page.getByRole('link', { name: 'Scenarios' }).click();
  await expect(page.getByRole('row', { name: /SCN\.01/ })).toContainText('order to check');
  await page.getByRole('link', { name: 'Compromise of the databases' }).click();
  await expect(page.getByTestId('steps-unordered')).toBeVisible();
  await page.getByRole('button', { name: 'The order is right' }).click();
  await expect(page.getByTestId('steps-unordered')).toBeHidden();
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');

  await page.getByRole('link', { name: 'Recommendations' }).click();
  await expect(page.getByTestId('row-REC02')).toBeVisible();

  await openPage(page, 'Audit details');
  await expect(page.getByLabel('Client', { exact: true })).toHaveValue('Example Corp');
  await expect(page.getByLabel('Lead auditor')).toHaveValue('Alice Martin');
});

test('imports into the empty current audit, numbering everything itself', async ({ page }) => {
  await openWithNewVault(page);
  await page.getByLabel('Audit name').fill('Empty one');
  await page.getByRole('button', { name: 'Create audit' }).click();
  await page.getByRole('button', { name: /^Audit:/ }).click();
  await page.getByRole('button', { name: 'Import from Excel…' }).click();
  const bytes = await buildXlsx(templateSheets());
  await page.getByTestId('audit-excel-file').setInputFiles({
    name: 'book.xlsx',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(bytes),
  });
  const dialog = page.getByRole('dialog', { name: 'Import from Excel' });
  await expect(dialog.getByLabel('The current audit, Empty one')).toBeChecked();
  await dialog.getByLabel("Keep the file's references and categories (e.g. VLN.05a)").uncheck();
  await dialog.getByRole('button', { name: 'Next: columns' }).click();
  await dialog.getByRole('button', { name: 'Next: review' }).click();
  await dialog.getByRole('button', { name: 'Import' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Audit: Empty one' })).toBeVisible();
  await expect(refs(page)).toHaveText(['VLN.02', 'VLN.03', 'VLN.01', 'VLN.04']);
});

test('refuses a file that is not an Excel workbook', async ({ page }) => {
  await openWithNewVault(page);
  await page.getByTestId('excel-file').setInputFiles({
    name: 'notes.xlsx',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('a,b\n1,2'),
  });
  const dialog = page.getByRole('dialog', { name: 'Import from Excel' });
  await expect(dialog.getByRole('alert')).toContainText('not an Excel file');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
});
