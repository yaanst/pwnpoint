import { readFileSync } from 'node:fs';
import { unzipStored } from '../../src/export/zip';
import { createAudit, expect, openPage, openWithNewVault, showField, test } from './fixtures';

test('a retest gives its own report: results, scenarios and what is left', async ({ page }) => {
  await openWithNewVault(page);
  await createAudit(page, 'ACME 2026');
  for (const [title, description] of [
    ['SQL injection', 'Original description.'],
    ['Weak password', 'Another one.'],
  ] as const) {
    await page.getByRole('button', { name: '+ New vulnerability' }).click();
    await page.getByLabel('Title', { exact: true }).fill(title);
    await showField(page, 'Description');
    await page.getByLabel('Description', { exact: true }).fill(description);
    await page
      .getByLabel('Set from a vector string')
      .fill('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H');
    await page.getByRole('button', { name: 'Apply' }).click();
    await page.getByRole('link', { name: '← Vulnerabilities' }).click();
  }
  await page.getByRole('checkbox', { name: 'Select every vulnerability shown' }).check();
  await page.getByRole('button', { name: 'Validate', exact: true }).click();
  // No retest yet: one report.
  await openPage(page, 'Report');
  await expect(page.getByRole('list', { name: 'Report slides' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Report shown' })).toHaveCount(0);

  // The same result for several at once, then one is corrected.
  await openPage(page, 'Vulnerabilities');
  await page.getByRole('checkbox', { name: 'Select every vulnerability shown' }).check();
  await page.getByLabel('Retest result').selectOption('fixed');
  await expect(page.getByText('Retest of 2 vulnerabilities: Fixed.')).toBeVisible();
  await page.getByRole('link', { name: 'Weak password' }).click();
  await page.getByLabel('Retest', { exact: true }).selectOption('not-fixed');
  await page.getByLabel('What was checked').fill('The old password still works.');
  await page
    .getByRole('group', { name: 'Report shown' })
    .getByRole('button', { name: 'Retest report' })
    .click();
  await expect(page.getByRole('img', { name: /^Slide preview of/ })).toContainText(
    'The old password still works.',
  );

  await openPage(page, 'Audit details');
  await expect(page.getByTestId('retest-summary')).toContainText('1 vulnerability fixed out of 2');
  await page.getByLabel('Conclusion of the retest').fill('One fix is missing.');

  await openPage(page, 'Report');
  await page.getByRole('button', { name: 'Retest report' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export retest report (.pptx)' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('ACME-2026-retest-report.pptx');
  const files = unzipStored(readFileSync(await download.path()));
  const text = [...files]
    .filter(([name]) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .flatMap(([, data]) => [...new TextDecoder().decode(data).matchAll(/<a:t>([^<]*)<\/a:t>/g)])
    .map((run) => run[1])
    .join(' ');
  for (const t of ['Retest report', 'One fix is missing.', 'The old password still works.']) {
    expect(text).toContain(t);
  }
  expect(text).not.toContain('Original description.');
});
