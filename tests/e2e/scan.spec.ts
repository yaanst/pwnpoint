import { BURP_SAMPLE, NESSUS_SAMPLE } from '../../src/import/testing';
import { createAudit, expect, openPage, openWithNewVault, test } from './fixtures';

test('imports the chosen issues of a scan as drafts, then finds them by host', async ({ page }) => {
  await openWithNewVault(page);
  await createAudit(page, 'ACME 2026');
  const choose = (name: string, text: string) =>
    page
      .getByTestId('scan-file')
      .setInputFiles({ name, mimeType: 'text/xml', buffer: Buffer.from(text) });
  const dialog = page.getByRole('dialog', { name: 'Import from a scanner' });

  await choose('scan.nessus', NESSUS_SAMPLE);
  await expect(dialog.getByTestId('scan-count')).toHaveText(
    '2 selected out of 2 (1 less severe not shown)',
  );
  await dialog.getByLabel('Show', { exact: true }).selectOption('None');
  await dialog.getByRole('checkbox', { name: 'Select Ping Test' }).uncheck();
  await dialog.getByRole('button', { name: 'Import 2 vulnerabilities' }).click();
  await expect(
    page.getByText(/Imported 2 vulnerabilities and 2 recommendations as drafts/),
  ).toBeVisible();
  await expect(page.getByTestId('row-VLN.01')).toContainText('Example Server < 2.4.9 RCE');
  await expect(page.getByTestId('row-VLN.01')).toContainText('9.8');

  // The scanner's severity is not lost when it gives no CVSS 3 vector.
  await page.getByRole('link', { name: 'TLS Version 1.0 Detected' }).click();
  await expect(page.getByTestId('finding-severity')).toHaveText('Not rated');
  await expect(page.getByRole('textbox', { name: 'Private notes' })).toHaveValue(
    /given by the scanner: Medium/,
  );
  await page.getByLabel('Title', { exact: true }).fill('Obsolete TLS');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  await page.getByRole('link', { name: '← Vulnerabilities' }).click();

  // The same file again: what is already there is not ticked, even with another title.
  await choose('scan.nessus', NESSUS_SAMPLE);
  await expect(dialog.getByTestId('scan-count')).toContainText('0 selected');
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  await choose('burp.xml', BURP_SAMPLE);
  await dialog.getByRole('button', { name: 'Import 2 vulnerabilities' }).click();
  await expect(page.getByTestId('row-VLN.03')).toContainText('SQL injection');

  await choose('bad.xml', '<a/>');
  await expect(dialog.getByRole('alert')).toContainText('not a Nessus');
  await dialog.getByRole('button', { name: 'Close' }).click();

  // From any page, to a vulnerability by the host it affects.
  await openPage(page, 'Recommendations');
  await page.keyboard.press('Control+k');
  const goTo = page.getByRole('dialog');
  await goTo.getByRole('combobox').fill('192.0.2.11');
  await expect(goTo.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Obsolete TLS');
});
