import { appendFileSync, copyFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { appHome, expect, test, TEST_PASSPHRASE } from './fixtures';

/**
 * Updating PwnPoint: Chromium shares the data between all local files. Firefox, with the setting
 * people have (see playwright.config.ts), keeps it with the path of the file.
 */
test('an update that takes the place of the old file keeps the data', async ({
  page,
  browserName,
}, info) => {
  const copy = (name: string) => {
    const path = info.outputPath(name);
    copyFileSync('dist/index.html', path);
    return { path, url: pathToFileURL(path).href };
  };
  const app = copy('pwnpoint.html');
  const elsewhere = copy('pwnpoint(1).html');
  const setup = page.getByRole('heading', { name: 'Protect your data' });
  const unlock = page.getByRole('heading', { name: 'Unlock PwnPoint' });
  const notice = page.getByTestId('firefox-data');

  await page.goto(app.url);
  await expect(setup).toBeVisible();
  await expect(notice).toHaveCount(browserName === 'firefox' ? 1 : 0);
  await page.getByLabel('Passphrase', { exact: true }).fill(TEST_PASSPHRASE);
  await page.getByLabel('Type it again').fill(TEST_PASSPHRASE);
  await page.getByRole('button', { name: 'Encrypt and continue' }).click();
  await expect(appHome(page)).toBeVisible();

  appendFileSync(app.path, '\n'); // another version, in the same place
  await page.goto('about:blank');
  await page.goto(app.url);
  await expect(unlock).toBeVisible();

  await page.goto(elsewhere.url);
  if (browserName === 'firefox') {
    await expect(setup).toBeVisible();
    await expect(notice).toContainText('They are not lost');
  } else {
    await expect(unlock).toBeVisible();
  }
});
