import { APP_URL, expect, openWithNewVault, TEST_PASSPHRASE, test } from './fixtures';

const theme = (page: import('@playwright/test').Page) =>
  page.evaluate(() => document.documentElement.dataset.theme ?? 'system');
const background = (page: import('@playwright/test').Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test('the colour mode follows the system, and a choice in Settings sticks', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openWithNewVault(page);
  expect(await theme(page)).toBe('system');
  expect(await background(page)).toBe('rgb(244, 243, 247)');

  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByLabel('Same as the system')).toBeChecked();
  await page.getByLabel('Dark', { exact: true }).check();
  expect(await theme(page)).toBe('dark');
  expect(await background(page)).toBe('rgb(21, 18, 28)');

  // Applied before the first render on the next visit (the unlock screen is already dark).
  await page.goto(APP_URL);
  expect(await theme(page)).toBe('dark');
  expect(await background(page)).toBe('rgb(21, 18, 28)');
  await page.getByLabel('Passphrase').fill(TEST_PASSPHRASE);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByLabel('Same as the system').check();
  expect(await theme(page)).toBe('system');
  expect(await background(page)).toBe('rgb(244, 243, 247)');
});
