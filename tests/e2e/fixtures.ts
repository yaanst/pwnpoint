import { test as base, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

/** URL of the built app, opened from disk like a user would. */
export const APP_URL = pathToFileURL(resolve('dist/index.html')).href;

const LOCAL_SCHEMES = ['file:', 'data:', 'blob:', 'about:'];

/**
 * Local-only guard. Every test using this fixture fails if any request leaves the
 * device, or if the page reports a CSP violation or an uncaught error.
 */
interface Guard {
  /** Mark a CSP violation as expected, for tests that check the CSP blocks something. */
  expectViolation(directive: string): void;
}

export const test = base.extend<{ guard: Guard }>({
  guard: [
    async ({ context, page }, use) => {
      const escaped: string[] = [];
      await context.route('**/*', (route) => {
        const url = route.request().url();
        if (LOCAL_SCHEMES.includes(new URL(url).protocol)) return route.continue();
        escaped.push(url);
        return route.abort('blockedbyclient');
      });
      context.on('request', (request) => {
        if (!LOCAL_SCHEMES.includes(new URL(request.url()).protocol)) escaped.push(request.url());
      });
      const errors: string[] = [];
      const expected = new Set<string>();
      page.on('pageerror', (error) => errors.push(error.message));
      await page.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (e) => {
          console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`);
        });
      });
      page.on('console', (msg) => {
        const text = msg.text();
        if (msg.type() !== 'error' || !text.startsWith('CSP violation')) return;
        if (![...expected].some((d) => text.startsWith(`CSP violation: ${d} `))) errors.push(text);
      });

      await use({ expectViolation: (directive) => expected.add(directive) });

      expect([...new Set(escaped)], 'requests that left the device').toEqual([]);
      expect(errors, 'page errors or CSP violations').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export const TEST_PASSPHRASE = 'correct horse battery staple';

/** Opens the app and completes first-run setup with an encryption passphrase. */
export async function openWithNewVault(page: import('@playwright/test').Page): Promise<void> {
  await page.goto(APP_URL);
  await page.getByLabel('Passphrase', { exact: true }).fill(TEST_PASSPHRASE);
  await page.getByLabel('Type it again').fill(TEST_PASSPHRASE);
  await page.getByRole('button', { name: 'Encrypt and continue' }).click();
  await expect(appHome(page)).toBeVisible();
}

/** The first screen once the vault is ready and there is no audit yet. */
export const appHome = (page: import('@playwright/test').Page) =>
  page.getByRole('heading', { name: 'Start an audit', level: 2 });

/** Creates an audit from the audit menu (it becomes the current one) and opens its vulnerabilities. */
export async function createAudit(page: import('@playwright/test').Page, name: string) {
  await page.getByRole('button', { name: /^Audit:/ }).click();
  await page.getByRole('button', { name: '+ New audit…' }).click();
  const dialog = page.getByRole('dialog', { name: 'New audit' });
  await dialog.getByLabel('Audit name').fill(name);
  await dialog.getByRole('button', { name: 'Create audit' }).click();
  await expect(page.getByRole('button', { name: `Audit: ${name}` })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Audit details', level: 2 })).toBeVisible();
  await openPage(page, 'Vulnerabilities');
}

/** Opens a page from the navigation. */
export async function openPage(page: import('@playwright/test').Page, name: string) {
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name, exact: true })
    .click();
}

/** Switches an optional vulnerability field on (its switch is off by default), once. */
export async function showField(page: import('@playwright/test').Page, name: string) {
  const sw = page.getByRole('switch', { name, exact: true });
  if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true');
}
