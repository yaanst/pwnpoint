import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { buildXlsx, NESSUS_SAMPLE, templateSheets } from '../../src/import/testing';
import { expect, openPage, openWithNewVault, test, createAudit, showField } from './fixtures';

/**
 * Accessibility audit with axe-core (WCAG 2.1 A and AA rules) on every page, in light and dark
 * mode. axe is injected by the test runner; it is never part of the app.
 */
const AXE_SOURCE = readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);

interface Violation {
  id: string;
  help: string;
  nodes: { target: string[]; failureSummary?: string }[];
}

async function audit(page: Page, where: string) {
  await page.evaluate(AXE_SOURCE);
  const violations = await page.evaluate(async () => {
    const axe = (
      window as unknown as {
        axe: { run: (c: unknown, o: unknown) => Promise<{ violations: Violation[] }> };
      }
    ).axe;
    const r = await axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return r.violations.map((v) => ({
      id: v.id,
      help: v.help,
      nodes: v.nodes.map((n) => ({ target: n.target, failureSummary: n.failureSummary })),
    }));
  });
  const report = violations.map(
    (v) =>
      `${where}: ${v.id} (${v.help})\n${v.nodes.map((n) => `  - ${n.target.join(' ')}: ${n.failureSummary ?? ''}`).join('\n')}`,
  );
  expect(report, report.join('\n')).toEqual([]);
}

async function pasteImage(page: Page) {
  await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 200;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.fillStyle = '#336699';
    ctx.fillRect(0, 0, 320, 200);
    const blob = await new Promise<Blob>((resolve, reject) =>
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/png'),
    );
    const dt = new DataTransfer();
    dt.items.add(new File([blob], 'shot.png', { type: 'image/png' }));
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', { value: dt });
    document.body.dispatchEvent(paste);
  });
}

for (const scheme of ['light', 'dark'] as const) {
  test(`every page passes axe in ${scheme} mode`, async ({ page, browserName }) => {
    // Playwright's Firefox build intermittently crashes the page process after a full axe run
    // (about 2 runs in 3, never with single rules or on a minimal page). axe checks the DOM,
    // ARIA and computed CSS, which are the same in both engines, so Chromium runs the audit.
    test.skip(browserName === 'firefox', 'axe-core crashes the Playwright Firefox page process');
    await page.emulateMedia({ colorScheme: scheme });
    await page.addInitScript(() => {
      delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    });
    await page.goto((await import('./fixtures')).APP_URL);
    await audit(page, 'setup');
    await openWithNewVault(page);
    await audit(page, 'start screen');

    await page.getByTestId('excel-file').setInputFiles({
      name: 'book.xlsx',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(await buildXlsx(templateSheets())),
    });
    const importDialog = page.getByRole('dialog', { name: 'Import from Excel' });
    await expect(importDialog.getByRole('button', { name: 'Next: columns' })).toBeVisible();
    await audit(page, 'import: sheets');
    await importDialog.getByRole('button', { name: 'Next: columns' }).click();
    await audit(page, 'import: columns');
    await importDialog.getByRole('button', { name: 'Next: review' }).click();
    await audit(page, 'import: review');
    await importDialog.getByRole('button', { name: 'Back' }).click();
    await importDialog.getByRole('button', { name: 'Back' }).click();
    await importDialog.getByRole('button', { name: 'Cancel' }).click();

    await createAudit(page, 'ACME 2026');
    await audit(page, 'vulnerabilities (empty audit)');

    await page.getByRole('button', { name: '+ New vulnerability' }).click();
    await page.getByLabel('Title', { exact: true }).fill('SQL injection');
    await showField(page, 'Description');
    await page.getByLabel('Description').fill('**Bold** and `code`.');
    await pasteImage(page);
    await expect(page.getByLabel('Caption for evidence 1')).toBeVisible();
    await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
    await page.getByLabel('Retest', { exact: true }).selectOption('fixed');
    await audit(page, 'vulnerability editor');
    await page.getByRole('button', { name: 'Save to library…' }).click();
    await expect(page.getByLabel('Language')).toBeVisible();
    await audit(page, 'save to library dialog');
    await page.getByRole('dialog').getByRole('button', { name: /^Save/ }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.getByRole('button', { name: 'Redact / crop evidence 1' }).click();
    await audit(page, 'redaction editor');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    await page.getByRole('link', { name: '← Vulnerabilities' }).click();
    await expect(page.getByTestId('row-VLN.01')).toBeVisible();
    await page.getByRole('checkbox', { name: 'Select VLN.01' }).check();
    await audit(page, 'vulnerabilities list');
    await page.getByRole('button', { name: 'From the library…' }).click();
    await expect(page.getByRole('dialog').getByRole('checkbox').first()).toBeVisible();
    await audit(page, 'library picker');
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Categories…' }).click();
    await audit(page, 'categories dialog');
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: /^Audit:/ }).click();
    await audit(page, 'audit menu');
    await page.getByRole('button', { name: 'Save audit file…' }).click();
    await audit(page, 'save audit dialog');
    await page.getByLabel('Encrypt the file with a passphrase').uncheck();
    const [saved] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('dialog').getByRole('button', { name: 'Save…' }).click(),
    ]);
    await page.getByLabel('Select VLN.01').check();
    await page.getByLabel('Retest result').selectOption('partial');
    await expect(page.getByText(/^Retest of 1 vulnerability/)).toBeVisible();
    await page.getByTestId('audit-file').setInputFiles(await saved.path());
    await audit(page, 'open audit file');
    await page.getByRole('button', { name: 'Next: check the changes' }).click();
    await expect(page.getByTestId('merge-differences')).toBeVisible();
    await audit(page, 'merge review');
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

    await page.getByTestId('scan-file').setInputFiles({
      name: 'scan.nessus',
      mimeType: 'text/xml',
      buffer: Buffer.from(NESSUS_SAMPLE),
    });
    const scanDialog = page.getByRole('dialog', { name: 'Import from a scanner' });
    await expect(
      scanDialog.getByRole('button', { name: 'Import 2 vulnerabilities' }),
    ).toBeVisible();
    await audit(page, 'scanner import');
    await scanDialog.getByRole('button', { name: 'Cancel' }).click();
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog').getByRole('option')).toHaveCount(1);
    await audit(page, 'go to dialog');
    await page.keyboard.press('Escape');

    await page.getByRole('link', { name: 'Scenarios' }).click();
    await audit(page, 'scenarios (empty)');
    await page.getByRole('button', { name: /New scenario/ }).click();
    await page.getByLabel('Title', { exact: true }).fill('Domain takeover');
    for (const [n, name] of [
      [1, 'Phishing'],
      [2, 'Domain admin'],
    ] as const) {
      await page.getByRole('button', { name: '+ Add technique' }).click();
      await page.getByLabel(`Technique (step ${n})`).fill(name);
    }
    await audit(page, 'scenario editor');

    await page.getByRole('link', { name: 'Recommendations' }).click();
    await audit(page, 'recommendations (empty)');
    await page.getByRole('button', { name: 'Categories…' }).click();
    await audit(page, 'recommendation categories dialog');
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: '+ New recommendation' }).click();
    await page.getByLabel('Title', { exact: true }).fill('Use prepared statements');
    await page.getByRole('checkbox', { name: /VLN\.01/ }).check();
    await audit(page, 'recommendation editor');
    await page.getByRole('link', { name: '← Recommendations' }).click();
    await expect(page.getByTestId('row-REC.01')).toBeVisible();
    await audit(page, 'recommendations list');

    await openPage(page, 'Audit details');
    await page.getByLabel('Client', { exact: true }).fill('ACME');
    await page.getByLabel('Security level', { exact: true }).selectOption('Pass');
    await expect(page.getByLabel('Why you chose this level yourself')).toBeVisible();
    await expect(page.getByTestId('report-checks')).toBeVisible();
    await audit(page, 'audit details');
    await openPage(page, 'Report');
    await expect(page.getByRole('list', { name: 'Report slides' })).toBeVisible();
    await audit(page, 'report');

    await openPage(page, 'Library');
    await audit(page, 'library');

    await page.getByRole('link', { name: 'CVSS calculator' }).click();
    // Environmental metrics: audit them open.
    const environmental = page.getByText("Environmental metrics (this client's context)");
    if (await environmental.count()) await environmental.click();
    await audit(page, 'CVSS calculator');
    await page.getByRole('link', { name: 'Settings' }).click();
    await audit(page, 'settings: appearance');
    for (const section of ['Report template', 'Backup', 'Security']) {
      await page.getByRole('link', { name: section }).click();
      await expect(page.getByText('Loading…')).toHaveCount(0);
      await audit(page, `settings: ${section}`);
    }
    await page.reload();
    await audit(page, 'unlock screen');
  });
}
