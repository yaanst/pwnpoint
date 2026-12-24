import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createProject, listFindings } from '../findings/repository';
import { listRecommendations } from '../recommendations/repository';
import { Vault } from '../storage/vault';
import { htmlToText, linksOf, unwrapText } from './plainText';
import { readScan, solutionTitle } from './scan';
import { importIssues } from './scanRepository';
import { BURP_SAMPLE, NESSUS_SAMPLE } from './testing';

const bytes = (t: string) => new TextEncoder().encode(t);

describe('unwrapText', () => {
  it('joins cut lines, keeps paragraphs and bullets, and escapes marks', () => {
    expect(
      unwrapText(
        'The remote\n  service is\nold.\n\n\nTwo cases :\n\n  - one\n    more\n  - two *x*',
      ),
    ).toBe('The remote service is old.\n\nTwo cases :\n\n- one more\n- two \\*x\\*');
  });
});

describe('htmlToText', () => {
  it('keeps paragraphs, bullets and bold, and drops every tag', () => {
    expect(
      htmlToText(
        '<p>An <b> injection</b>&nbsp;&lt;here&gt;.</p><ul><li>one</li><li>a_*b</li></ul>x<br>y',
      ),
    ).toBe('An **injection** <here>.\n- one\n- a_\\*b\n\nx\ny');
    expect(htmlToText('<img src=x onerror="alert(1)">a < b<script>s</script>')).toBe('a < bs');
  });
  it('leaves bold out when it spans lines or is empty', () => {
    expect(htmlToText('<b></b><b>a<br>b</b>')).toBe('a\nb');
  });
  it('lists web links once', () => {
    expect(
      linksOf(
        '<a href="https://a.test/?x=1&amp;y=2">a</a><a href=\'javascript:x\'>b</a><a class="c" href="https://a.test/?x=1&amp;y=2">',
      ),
    ).toEqual(['https://a.test/?x=1&y=2']);
  });
});

describe('readScan', () => {
  it('groups a Nessus file by plugin over every host', () => {
    const { tool, issues } = readScan(bytes(NESSUS_SAMPLE));
    expect(tool).toBe('Nessus');
    expect(issues.map((i) => [i.title, i.severity, i.assets])).toEqual([
      ['Example Server < 2.4.9 RCE', 'Critical', ['192.0.2.10:8080']],
      ['TLS Version 1.0 Detected', 'Medium', ['192.0.2.10:443', '192.0.2.11:443']],
      ['Ping Test', 'None', ['192.0.2.10']],
    ]);
    const [rce, tls, ping] = issues;
    expect(rce?.cvss).toMatchObject({ AV: 'N', AC: 'L', C: 'H' });
    expect(rce?.references).toEqual(['CVE-2099-0001', 'https://vendor.example/advisory']);
    expect(rce?.description).toBe('The remote server is older than 2.4.9 & lets anyone run code.');
    // A vector of CVSS 2 only: not rated, but the auditor sees it.
    expect(tls?.cvss).toBeUndefined();
    expect(tls?.notes).toContain('CVSS 2 score: 5.0');
    expect(tls?.cvss).toBeUndefined();
    expect(tls?.notes).toContain('Severity given by the scanner: Medium');
    expect(tls?.notes).toContain('192.0.2.11:443:\nTLSv1 is enabled');
    expect(ping?.solution).toBe('');
  });

  it('groups a Burp file by issue type, its document type ignored', () => {
    const { tool, issues } = readScan(bytes(BURP_SAMPLE));
    expect(tool).toBe('Burp Suite');
    expect(issues.map((i) => i.title)).toEqual([
      'SQL injection',
      'Cookie without HttpOnly flag set',
    ]);
    const [sql] = issues;
    expect(sql).toMatchObject({
      severity: 'High',
      assets: [
        'https://shop.example/login [user parameter]',
        'https://shop.example/search [q parameter]',
      ],
      references: ['CWE-89: SQL Injection', 'https://portswigger.example/sql'],
    });
    expect(sql?.solution).toContain('**parameterized queries**');
    expect(sql?.notes).toContain('confidence Certain');
    expect(sql?.notes).toContain('The **user** parameter');
  });

  it('refuses anything else with a clear message', () => {
    for (const [file, message] of [
      ['<a/>', 'not a Nessus'],
      ['hello', 'not a readable XML'],
      ['<issues burpVersion="1"></issues>', 'no issue'],
      ['<!DOCTYPE issues [<!ENTITY x "y"', 'Unclosed document type'],
    ] as const) {
      expect(() => readScan(bytes(file)), file).toThrow(message);
    }
  });

  it('never expands the entities a file declares', () => {
    const file = BURP_SAMPLE.replace(']>', '<!ENTITY boom "BOOM">\n]>').replace(
      '<host ip="192.0.2.20">https://shop.example',
      '<host ip="192.0.2.20">&boom;https://shop.example',
    );
    const text = JSON.stringify(readScan(bytes(file)));
    expect(text).toContain('&boom;');
    expect(text).not.toContain('BOOM');
  });
});

describe('importing issues', () => {
  it('creates drafts, and one action per solution', async () => {
    const vault = await Vault.open({ name: 'scan-import', iterations: 1_000 });
    await vault.setup(null);
    const p = await createProject(vault, 'P');
    const { issues } = readScan(bytes(NESSUS_SAMPLE));
    const twice = [
      ...issues,
      { ...(issues[0] as (typeof issues)[number]), key: 'x', title: 'Same fix' },
    ];
    expect(await importIssues(vault, p.id, twice, { recommendations: true })).toEqual({
      findings: 4,
      recommendations: 2,
    });
    const findings = await listFindings(vault, p.id);
    expect(findings.every((f) => f.status === 'draft')).toBe(true);
    expect(findings.filter((f) => f.cvssRated)).toHaveLength(2);
    expect(findings.map((f) => f.number).sort()).toEqual([1, 2, 3, 4]);
    const recs = await listRecommendations(vault, p.id);
    expect(
      recs.find((r) => r.title === 'Upgrade to version 2.4.9 or later')?.findingIds,
    ).toHaveLength(2);
    vault.close();
  });

  it('titles an action with a short first sentence only', () => {
    expect(solutionTitle('Upgrade to 1.2.3. Then restart.', 'X')).toBe('Upgrade to 1.2.3');
    expect(solutionTitle('a '.repeat(100), 'X')).toBe('Fix: X');
  });
});
