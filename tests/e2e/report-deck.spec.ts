import { flags } from '../../src/flags';
import { unzipStored } from '../../src/export/zip';
import { readFileSync } from 'node:fs';
import { expect, openWithNewVault, test, createAudit } from './fixtures';

// The feature ships behind the reportDeck flag; these tests run once it is switched on.
test.skip(!flags.reportDeck, 'reportDeck is off');

test('previews and exports the report deck with the report style', async ({ page }, testInfo) => {
  await openWithNewVault(page);
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('link', { name: 'Report template' }).click();
  await page.getByLabel('Primary (titles, table headers)').fill('#451dc7');
  await page.getByLabel('Footer text').fill('Restricted');
  await expect(page.getByRole('status').filter({ hasText: 'Theme saved.' })).toBeVisible();

  await page.getByRole('link', { name: 'Vulnerabilities', exact: true }).click();
  await createAudit(page, 'ACME');
  await page.getByRole('link', { name: 'Report', exact: true }).click();
  await page.getByLabel('Client').fill('ACME Corp');
  await page.getByLabel('Product or system').fill('Customer portal');
  await page.getByLabel('Strengths').fill('MFA on every account');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');

  const slides = page.getByRole('list', { name: 'Report slides' }).getByRole('img');
  await expect(slides).toHaveCount(12);
  await expect(slides.nth(0)).toContainText('ACME Corp - Customer portal');
  await expect(slides.nth(4)).toContainText('MFA on every account');
  await expect(slides.nth(2)).toContainText('Restricted');
  // No scenario is rated yet: the only warning is that the security level is not rated.
  await expect(page.getByTestId('report-warnings')).toHaveText(
    'Slide 5: No attack scenario is rated: the security level is “not rated”.',
  );

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export report (.pptx)' }).click();
  const file = testInfo.outputPath('report.pptx');
  await (await download).saveAs(file);
  const entries = unzipStored(new Uint8Array(readFileSync(file)));
  const slideFiles = [...entries.keys()].filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
  expect(slideFiles).toHaveLength(12);
  const modalities = new TextDecoder().decode(entries.get('ppt/slides/slide3.xml'));
  expect(modalities).toContain('ACME Corp');
  expect(modalities).toContain('451DC7');
});

test('adds the scenario, vulnerability and action plan slides', async ({ page }) => {
  await openWithNewVault(page);
  await createAudit(page, 'ACME');
  await page.getByLabel('New vulnerability in a category').click();
  await page.getByRole('button', { name: /^VLN\.NET / }).click();
  await page.getByLabel('Title', { exact: true }).fill('SMBv1 enabled');
  // A finding needs a CVSS score before it can be validated.
  await page
    .getByLabel('Set from a vector string')
    .fill('CVSS:3.1/AV:A/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H');
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.getByLabel('Status').selectOption('validated');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  await page.getByRole('button', { name: '+ New recommendation for this vulnerability' }).click();
  await expect(page.getByRole('heading', { name: /REC\.01/ })).toBeVisible();
  await page.getByLabel('Title', { exact: true }).fill('Disable SMBv1');
  await page.getByLabel('Priority').selectOption('3');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');

  const nav = page.getByRole('navigation');
  await nav.getByRole('link', { name: 'Scenarios' }).click();
  await page.getByRole('button', { name: /New scenario/ }).click();
  await page.getByLabel('Title', { exact: true }).fill('Ransomware');
  const picker = page.getByRole('combobox', { name: 'Add a vulnerability' });
  await picker.fill('VLN.NET.01');
  await expect(
    page.getByRole('listbox', { name: 'Vulnerabilities' }).getByRole('option'),
  ).toHaveCount(1);
  await picker.press('Enter');
  await page.getByRole('button', { name: 'Use the suggestion' }).click();
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');

  await nav.getByRole('link', { name: 'Report', exact: true }).click();
  const slides = page.getByRole('list', { name: 'Report slides' }).getByRole('img');
  // + agenda, matrix and detail; + agenda, table of vulnerabilities and vulnerability; + agenda and action plan.
  await expect(slides).toHaveCount(20);
  await expect(slides.nth(6)).toContainText('Identified attack scenarios');
  await expect(slides.nth(7)).toContainText('SCN.01 – Ransomware');
  await expect(slides.nth(10)).toContainText('VLN.NET.01 – SMBv1 enabled');
  await expect(slides.nth(10)).toContainText('REC.01');
  await expect(slides.nth(12)).toContainText('Proposed action plan');
});
