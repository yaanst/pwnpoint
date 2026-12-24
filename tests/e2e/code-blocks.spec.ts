import { readFileSync } from 'node:fs';
import { unzipStored } from '../../src/export/zip';
import { createAudit, expect, openPage, openWithNewVault, showField, test } from './fixtures';

const REQUEST = [
  'POST /login HTTP/1.1',
  'Host: shop.example',
  '',
  '{',
  '    "user": "admin",',
  '    "x": "<img src=x onerror=alert(1)>"',
  '}',
];

test('a request in a code block is the same in the preview, the slide and PowerPoint', async ({
  page,
}) => {
  await openWithNewVault(page);
  await createAudit(page, 'ACME');
  await page.getByRole('button', { name: '+ New vulnerability' }).click();
  await page.getByLabel('Title', { exact: true }).fill('SQL injection');
  await page
    .getByLabel('Set from a vector string')
    .fill('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H');
  await page.getByRole('button', { name: 'Apply' }).click();
  await showField(page, 'Description');
  await page
    .getByLabel('Description', { exact: true })
    .fill(`Send this:\n\`\`\`http\n${REQUEST.join('\n')}\n\`\`\``);
  await showField(page, 'Steps to reproduce');
  await page.getByRole('button', { name: '+ Add step' }).click();
  await page
    .getByRole('textbox', { name: 'Step 1' })
    .fill('Try every user:\n```\nfor u in $(cat users); do\n  curl -s "$u"\ndone\n```');
  await page.getByLabel('Status').selectOption('validated');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');

  await page.getByRole('button', { name: 'Preview' }).first().click();
  const code = page.getByTestId('f-description-preview').locator('pre');
  expect(await code.evaluate((e) => e.textContent)).toBe(REQUEST.join('\n'));
  await expect(code.locator('img')).toHaveCount(0);

  // Indents are drawn, not only present in the text.
  const slide = page.locator('.slide-svg').first();
  const left = (text: string, offset = 0) =>
    slide
      .locator('text', { hasText: text })
      .first()
      .evaluate((e, at) => {
        const node = e.querySelector('tspan')?.firstChild;
        if (!node) throw new Error('no text');
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + 1);
        return range.getBoundingClientRect().left;
      }, offset);
  expect(await left('"user": "admin",', 4)).toBeGreaterThan((await left('POST /login')) + 3);

  await openPage(page, 'Report');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /^Export .*\(\.pptx\)/ }).click(),
  ]);
  const files = unzipStored(readFileSync(await download.path()));
  const slides = [...files]
    .filter(([name]) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .map(([, data]) => new TextDecoder().decode(data));
  const xml = slides.find((s) => s.includes('POST /login')) ?? '';
  expect(xml).toContain('<a:t>    &quot;user&quot;: &quot;admin&quot;,</a:t>');
  expect(xml).toContain('<a:t>  curl -s &quot;$u&quot;</a:t>');
});
