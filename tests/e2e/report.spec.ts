import { expect, openPage, openWithNewVault, test, TEST_PASSPHRASE, createAudit } from './fixtures';

test('fills the mission details and executive summary; the security level follows the scenarios', async ({
  page,
}) => {
  await openWithNewVault(page);
  await createAudit(page, 'ACME');

  await openPage(page, 'Audit details');
  await expect(page.getByTestId('security-level')).toHaveText('Not rated');
  await expect(page.getByTestId('security-basis')).toContainText('No rated attack scenario yet');
  await expect(page.getByTestId('security-sentence')).toHaveText(
    'The security level is not rated yet: rate an attack scenario, or choose a level.',
  );
  await expect(page.getByTestId('report-checks')).toContainText('Add the client’s name.');

  await page.getByLabel('Client', { exact: true }).fill('ACME Corp');
  await page.getByLabel('Product or system').fill('Customer portal');
  await page.getByLabel('First day').fill('2026-10-12');
  await page.getByLabel('Last day').fill('2026-10-16');
  await page.getByLabel('Assessment type').fill('Web application assessment');
  await page.getByLabel('Auditors').fill('A. Auditor\nB. Auditor');
  await page.getByLabel('Strengths').fill('MFA everywhere');
  await page.getByLabel('Why (completes the sentence above)').fill('one major scenario was found');
  await expect(page.getByTestId('report-checks')).toHaveText(
    /^To doThe report says that the security level is not rated\. [^.]*\.Open$/,
  );
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');

  // A Major scenario (Likely × Medium) raises the level.
  await page.getByRole('link', { name: 'Scenarios' }).click();
  await page.getByRole('button', { name: /New scenario/ }).click();
  await page.getByLabel('Title', { exact: true }).fill('Account takeover');
  await page.getByLabel('Exploitability', { exact: true }).selectOption('4');
  await page.getByLabel('Impact', { exact: true }).selectOption('3');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  await openPage(page, 'Audit details');
  await expect(page.getByTestId('security-level')).toHaveText('Improvements required');
  await expect(page.getByTestId('security-basis')).toHaveText(
    'At least 1 major attack scenario identified. Set by SCN.01 (Major).',
  );
  await expect(page.getByTestId('security-sentence')).toHaveText(
    'Customer portal’s security level is Improvements required, as one major scenario was found.',
  );
  await expect(page.getByTestId('report-checks')).not.toContainText('Rate at least one scenario');

  // The auditor's own level counts once it is explained, and the slide says so.
  await page.getByLabel('Security level', { exact: true }).selectOption('Unsatisfactory');
  await expect(page.getByTestId('security-level')).toHaveText('Improvements required');
  await expect(page.getByTestId('report-checks')).toContainText('ignored until you explain it');
  await page.getByLabel('Why you chose this level yourself').fill('Exposed to the Internet.');
  await expect(page.getByTestId('security-level')).toHaveText('Unsatisfactory');
  await expect(page.getByTestId('security-basis')).toHaveText(
    'Chosen by you: the attack scenarios alone give Improvements required.',
  );
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  await openPage(page, 'Report');
  await expect(
    page
      .getByRole('list', { name: 'Report slides' })
      .getByText(/Set by the auditors/)
      .first(),
  ).toBeAttached();
  await openPage(page, 'Audit details');
  await page.getByLabel('Security level', { exact: true }).selectOption('');
  await expect(page.getByTestId('security-level')).toHaveText('Improvements required');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');

  await page.reload();
  await page.getByLabel('Passphrase').fill(TEST_PASSPHRASE);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByLabel('Client', { exact: true })).toHaveValue('ACME Corp');
  await expect(page.getByLabel('Last day')).toHaveValue('2026-10-16');
  await expect(page.getByLabel('Auditors')).toHaveValue('A. Auditor\nB. Auditor');
});
