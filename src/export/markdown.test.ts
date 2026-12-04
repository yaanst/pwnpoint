import { describe, expect, it } from 'vitest';
import { type Finding, newFinding } from '../findings/model';
import { cell, findingMarkdown, projectMarkdown } from './markdown';

const finding = (patch: Partial<Finding> = {}): Finding => ({
  ...newFinding('f1', 'p1', 4, 0),
  title: 'Stored XSS',
  assets: ['app.example.test', ' '],
  description: 'The **comment** field is not encoded.',
  impact: '- Session theft',
  steps: ['Log in', 'Post `<script>`'],
  references: ['OWASP A03'],
  cvss: { AV: 'N', AC: 'L', PR: 'L', UI: 'R', S: 'C', C: 'L', I: 'L', A: 'N' },
  ...patch,
});

describe('findingMarkdown evidence', () => {
  it('adds the caption for all the evidence after the figures', () => {
    const md = findingMarkdown(finding({ evidenceCaption: 'Taken on\n12 May' }), ['A', ''], 'en');
    expect(md).toContain('- Figure 1: A\n- Figure 2\n\nTaken on 12 May\n');
    expect(findingMarkdown(finding({ evidenceCaption: 'Alone' }), [], 'en')).not.toContain('Alone');
  });
});

describe('cell', () => {
  it('escapes backslashes before pipes, so both survive', () => {
    expect(cell('a\\|b')).toBe('a\\\\\\|b');
    expect(cell('  C:\\Users\\x \n y ')).toBe('C:\\\\Users\\\\x y');
  });

  it('keeps backslashes as they are inside code, but still escapes pipes there', () => {
    expect(cell('Run `C:\\temp\\a|b` then a\\b')).toBe('Run `C:\\temp\\a\\|b` then a\\\\b');
    expect(cell('An unclosed ` keeps escaping \\')).toBe('An unclosed ` keeps escaping \\\\');
    expect(cell('   ')).toBe('—');
  });
});

describe('findingMarkdown', () => {
  it('writes every section in order, keeping Markdown-lite as is', () => {
    const recs = [
      {
        ref: 'REC.HAR.01',
        category: 'Hardening',
        title: 'Encode output',
        description: 'Encode on output;\nuse a | safe template.',
      },
    ];
    expect(findingMarkdown(finding(), ['Payload stored', ''], 'en', 2, recs)).toBe(
      [
        '## VLN.04 Stored XSS',
        '',
        '**Severity:** Medium (CVSS 3.1 5.4, `CVSS:3.1/AV:N/AC:L/PR:L/UI:R/S:C/C:L/I:L/A:N`)',
        '',
        '### Affected assets',
        '',
        '- app.example.test',
        '',
        '### Description',
        '',
        'The **comment** field is not encoded.',
        '',
        '### Impact',
        '',
        '- Session theft',
        '',
        '### Steps to reproduce',
        '',
        '1. Log in',
        '2. Post `<script>`',
        '',
        '### Recommendations',
        '',
        '| Reference | Category | Recommendation | Description |',
        '| --- | --- | --- | --- |',
        '| REC.HAR.01 | Hardening | Encode output | Encode on output; use a \\| safe template. |',
        '',
        '### References',
        '',
        '- OWASP A03',
        '',
        '### Evidence',
        '',
        '- Figure 1: Payload stored',
        '- Figure 2',
        '',
      ].join('\n'),
    );
  });

  it('skips empty sections and shows a justified override, in French', () => {
    const md = findingMarkdown(
      finding({
        title: '',
        assets: [],
        impact: '',
        steps: [],
        references: [],
        severityOverride: { severity: 'High', justification: 'Exposed\nto the Internet' },
      }),
      [],
      'fr',
    );
    expect(md).toContain('## VLN.04 Vulnérabilité sans titre');
    expect(md).toContain('**Sévérité:** Élevée');
    expect(md).toContain('**Sévérité ajustée:** Exposed to the Internet');
    expect(md).not.toContain('Impact');
    expect(md).not.toContain('Preuves');
  });
});

describe('findingMarkdown severity', () => {
  it('says Info for a score of 0.0 and Not rated when the CVSS was never set', () => {
    const none = { AV: 'N', AC: 'L', PR: 'N', UI: 'N', S: 'U', C: 'N', I: 'N', A: 'N' } as const;
    const info = findingMarkdown(finding({ cvss: { ...none }, cvssRated: true }), [], 'en');
    expect(info).toContain('**Severity:** Info (CVSS 3.1 0.0,');
    const unrated = findingMarkdown(finding({ cvss: { ...none } }), [], 'en');
    expect(unrated).toContain('**Severity:** Not rated');
    expect(unrated).not.toContain('CVSS 3.1 0.0');
  });
});

describe('projectMarkdown', () => {
  it('starts with the project title and count, then each vulnerability', () => {
    const md = projectMarkdown(
      'Acme',
      [
        { finding: finding(), captions: [] },
        { finding: finding({ id: 'f2', number: 5, title: 'Weak TLS' }), captions: [] },
      ],
      'en',
    );
    expect(md.startsWith('# Acme\n\n2 vulnerabilities\n\n## VLN.04 Stored XSS')).toBe(true);
    expect(md).toContain('\n## VLN.05 Weak TLS');
  });
});
