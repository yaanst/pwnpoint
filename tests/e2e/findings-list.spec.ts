import type { Page } from '@playwright/test';
import { expect, openWithNewVault, test, createAudit, showField } from './fixtures';

/** Creates a vulnerability through the UI and comes back to the list. */
async function addFinding(page: Page, title: string, impact: 'High' | 'Low' | 'None', asset = '') {
  await page.getByRole('button', { name: '+ New vulnerability' }).click();
  await page.getByLabel('Title', { exact: true }).fill(title);
  await showField(page, 'Affected assets');
  if (asset) await page.getByLabel('Affected assets').fill(asset);
  if (impact !== 'None') {
    await page
      .getByRole('radiogroup', { name: /Confidentiality/ })
      .getByRole('radio', { name: new RegExp(impact) })
      .click();
  }
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  await page.getByRole('link', { name: '← Vulnerabilities' }).click();
}

const rows = (page: Page) => page.locator('tbody tr');

test.beforeEach(async ({ page }) => {
  await openWithNewVault(page);
  await createAudit(page, 'ACME');
  await addFinding(page, 'Weak TLS on VPN', 'Low', 'vpn.acme.local'); // VLN.01, 5.3 Medium
  await addFinding(page, 'SQL injection in portal', 'High'); // VLN.02, 7.5 High
  await addFinding(page, 'Server banner disclosure', 'None'); // VLN.03, CVSS never set: Not rated
});

test('lists vulnerabilities in a table sorted by severity, and filters them', async ({ page }) => {
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).locator('td.ref')).toHaveText(['VLN.02', 'VLN.01', 'VLN.03']);
  await expect(page.getByTestId('findings-count')).toHaveText('3 vulnerabilities');

  await page.getByLabel('Severity', { exact: true }).selectOption('High');
  await expect(rows(page).locator('td.ref')).toHaveText(['VLN.02']);
  await expect(page.getByTestId('findings-count')).toHaveText('Showing 1 of 3 vulnerabilities');

  await page.getByLabel('Severity', { exact: true }).selectOption({ label: 'Not rated' });
  await expect(rows(page).locator('td.ref')).toHaveText(['VLN.03']);
  await expect(rows(page).first()).toContainText('—');

  await page.getByLabel('Severity', { exact: true }).selectOption('');
  await page.getByLabel('Search').fill('VPN.ACME');
  await expect(rows(page).locator('td.ref')).toHaveText(['VLN.01']);

  await page.getByLabel('Search').fill('vln.03');
  await expect(rows(page).locator('td.ref')).toHaveText(['VLN.03']);

  await page.getByLabel('Search').fill('');
  await page.getByLabel('Status', { exact: true }).selectOption('validated');
  await expect(page.getByText('No vulnerability matches these filters.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(rows(page)).toHaveCount(3);
});

test('duplicates a vulnerability with the next number', async ({ page }) => {
  await page.getByRole('button', { name: 'Duplicate VLN.02' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'duplicated' })).toHaveText(
    'VLN.02 duplicated as VLN.04.',
  );
  await expect(page.getByTestId('row-VLN.04')).toContainText('SQL injection in portal (copy)');
  await expect(page.getByTestId('row-VLN.04')).toContainText('High');
});

test('deletes only after confirmation, and never reuses the number', async ({ page }) => {
  await page.getByRole('button', { name: 'Delete VLN.03' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete VLN.03?' });
  await expect(dialog).toContainText('Server banner disclosure');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(rows(page)).toHaveCount(3);

  await page.getByRole('button', { name: 'Delete VLN.03' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete vulnerability' }).click();
  await expect(page.getByTestId('row-VLN.03')).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'deleted' })).toHaveText(
    'VLN.03 deleted.',
  );

  await addFinding(page, 'New one', 'None');
  await expect(page.getByTestId('row-VLN.04')).toContainText('New one');
});

test('deletes from the editor without the pending autosave bringing it back', async ({ page }) => {
  await page.getByRole('link', { name: 'Weak TLS on VPN' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Edited just before deleting');
  await page.getByRole('button', { name: 'Delete vulnerability' }).click(); // within the autosave delay
  await page.getByRole('dialog').getByRole('button', { name: 'Delete vulnerability' }).click();
  await expect(page.getByRole('heading', { name: 'Vulnerabilities', level: 2 })).toBeVisible();
  await page.waitForTimeout(1000); // longer than the autosave delay
  await page.reload();
  await page.getByLabel('Passphrase').fill('correct horse battery staple');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.getByTestId('row-VLN.01')).toHaveCount(0);
});

test('renames the audit', async ({ page }) => {
  await page.getByRole('button', { name: /^Audit:/ }).click();
  await page.getByRole('button', { name: 'Rename…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Rename audit' });
  await dialog.getByLabel('Audit name').fill('ACME external 2026');
  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Audit: ACME external 2026' })).toBeVisible();
});

test('sorts the list by clicking a column header, again to reverse', async ({ page }) => {
  const refs = page.locator('tbody tr td.ref');
  await expect(refs).toHaveText(['VLN.02', 'VLN.01', 'VLN.03']); // report order
  const header = (name: string) => page.getByRole('columnheader', { name });
  await header('Ref').getByRole('button').click();
  await expect(refs).toHaveText(['VLN.01', 'VLN.02', 'VLN.03']);
  await expect(header('Ref')).toHaveAttribute('aria-sort', 'ascending');
  await header('Ref').getByRole('button').click();
  await expect(refs).toHaveText(['VLN.03', 'VLN.02', 'VLN.01']);
  await header('CVSS').getByRole('button').click();
  await expect(refs).toHaveText(['VLN.02', 'VLN.01', 'VLN.03']);
  await expect(header('CVSS')).toHaveAttribute('aria-sort', 'descending');
  await expect(header('Ref')).not.toHaveAttribute('aria-sort');
  // Kept when coming back from the editor.
  await page.getByRole('link', { name: 'Weak TLS on VPN' }).click();
  await page.getByRole('link', { name: '← Vulnerabilities' }).click();
  await expect(header('CVSS')).toHaveAttribute('aria-sort', 'descending');
});

test('optional fields: off by default, on when filled, off empties after asking', async ({
  page,
}) => {
  await page.getByRole('link', { name: 'Weak TLS on VPN' }).click();
  const assets = page.getByRole('switch', { name: 'Affected assets', exact: true });
  await expect(assets).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('switch', { name: 'Impact', exact: true })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await expect(page.getByLabel('Impact', { exact: true })).toHaveCount(0);

  await assets.click();
  const dialog = page.getByRole('dialog', { name: 'Remove the affected assets?' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('Affected assets')).toHaveValue('vpn.acme.local');
  await assets.click();
  await dialog.getByRole('button', { name: 'Remove' }).click();
  await expect(assets).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByLabel('Affected assets')).toHaveCount(0);
  // Back to the list (it waits for pending saves), then open it again: the field stays empty.
  // A reload right away could beat the autosave, which reads "All changes saved" until it starts.
  await page.getByRole('link', { name: '← Vulnerabilities' }).click();
  await expect(page.getByTestId('row-VLN.01')).toBeVisible();
  await page.getByRole('link', { name: 'Weak TLS on VPN' }).click();
  await expect(page.getByRole('switch', { name: 'Affected assets', exact: true })).toHaveAttribute(
    'aria-checked',
    'false',
  );
});
