import { describe, expect, it } from 'vitest';
import { type Finding, newFinding } from '../findings/model';
import { newRecommendation, type Recommendation } from '../recommendations/model';
import type { EvidenceRef, Slide, TextElement } from '../slides/layout';
import { findingSlidesOf } from './testing';

const finding = (patch: Partial<Finding> = {}): Finding => ({
  ...newFinding('f1', 'sample', 7, 0),
  title: 'SQL injection',
  description: 'The **q** parameter is concatenated.',
  cvss: { AV: 'N', AC: 'L', PR: 'N', UI: 'N', S: 'U', C: 'H', I: 'H', A: 'H' },
  ...patch,
});
const ev = (n: number): EvidenceRef[] =>
  Array.from({ length: n }, (_, i) => ({ id: `e${i}`, width: 1600, height: 900, caption: '' }));
const slides = (f: Finding, evidence: EvidenceRef[] = [], recs: Recommendation[] = []) =>
  findingSlidesOf(f, { evidence, recommendations: recs });
const byRole = (s: Slide | undefined, role: string) =>
  (s?.elements ?? []).filter((e): e is TextElement => e.kind === 'text' && e.role === role);
const textOf = (e: TextElement) => e.paragraphs.map((p) => p.runs.map((r) => r.text).join(''));

describe('vulnerability slides', () => {
  it('uses the report layout: running header, reference and title, page number', () => {
    const [s] = slides(finding({ status: 'draft' }));
    expect(textOf(byRole(s, 'title')[0] as TextElement)).toEqual(['VLN.07 – SQL injection']);
    expect(textOf(byRole(s, 'running-header')[0] as TextElement)[0]).toContain('ACME');
    expect(textOf(byRole(s, 'page-number')[0] as TextElement)).toEqual(['| 8']);
  });

  it('shows Info for 0.0, and dashes with a warning while the CVSS is not set', () => {
    const none = { AV: 'N', AC: 'L', PR: 'N', UI: 'N', S: 'U', C: 'N', I: 'N', A: 'N' } as const;
    const cells = (s: Slide | undefined) =>
      (s?.elements ?? []).flatMap((e) => (e.kind === 'text' ? textOf(e) : []));
    const [info] = slides(finding({ cvss: { ...none }, cvssRated: true }));
    expect(cells(info)).toContain('Info');
    expect(cells(info)).toContain('0.0');
    expect(info?.warnings).toEqual([]);
    const [unrated] = slides(finding({ cvss: { ...none } }));
    expect(cells(unrated)).toContain('Not rated');
    expect(cells(unrated)).not.toContain('0.0');
    expect(unrated?.warnings).toContain('This vulnerability has no CVSS score yet.');
  });

  it('shows the description alone without a heading', () => {
    const [s] = slides(finding());
    expect(byRole(s, 'heading')).toEqual([]);
    expect(textOf(byRole(s, 'description')[0] as TextElement)).toEqual([
      'The q parameter is concatenated.',
    ]);
  });

  it('adds affected assets and impact under headings, in that order', () => {
    const [s] = slides(finding({ assets: ['db01', 'portal'], impact: '- Data theft' }));
    expect(byRole(s, 'heading').map((e) => textOf(e)[0])).toEqual([
      'Affected assets',
      'Description',
      'Impact',
    ]);
    const tops = byRole(s, 'heading').map((e) => e.x * 100 + e.y); // two columns
    expect([...tops].sort((a, b) => a - b)).toEqual(tops);
    expect(s?.warnings).toEqual([]);
  });

  it('lists the steps to reproduce, numbered, after the impact', () => {
    const [s] = slides(
      finding({ impact: 'Data theft', steps: ['Open the search', ' ', "Send `q=1'`"] }),
    );
    expect(byRole(s, 'heading').map((e) => textOf(e)[0])).toEqual([
      'Description',
      'Impact',
      'Steps to reproduce',
    ]);
    const steps = byRole(s, 'section').at(-1);
    expect(steps && textOf(steps)).toEqual(['1. Open the search', "2. Send q=1'"]);
  });

  it('keeps the lines of a step: a script must still run once copied', () => {
    const [s] = slides(finding({ steps: ['for u in a b; do\n  curl -s "$u"\ndone'] }));
    const steps = byRole(s, 'section').at(-1);
    expect(steps && textOf(steps)).toEqual(['1. for u in a b; do', 'curl -s "$u"', 'done']);
  });

  it('writes a code block as it was typed, in the monospaced font, over as many slides as needed', () => {
    const code = [
      'POST /login HTTP/1.1',
      '',
      '    {"user": "a",   "x": 1}',
      ...Array.from({ length: 90 }, (_, i) => `  line ${i}`),
    ];
    const all = slides(
      finding({ description: '', steps: [`Send:\n\`\`\`\n${code.join('\n')}\n\`\`\``] }),
    );
    expect(all.length).toBeGreaterThan(1);
    // The section's name in the slide header has the same role.
    const texts = all.flatMap((s) => byRole(s, 'section')).filter((e) => e.y > 1);
    const paragraphs = texts.flatMap((e) => e.paragraphs);
    expect(paragraphs.map((p) => p.runs.map((r) => r.text).join(''))).toEqual([
      '1. Send:',
      ...code,
    ]);
    expect(paragraphs.slice(1).every((p) => p.runs.every((r) => r.mono))).toBe(true);
    // The preview has the same lines, indents and empty lines included.
    const lines = texts.flatMap((e) => e.lines);
    expect(lines.map((l) => l.line.map((r) => r.text).join(''))).toEqual(['1. Send:', ...code]);
  });

  it('puts the number above a step that is only code', () => {
    const [s] = slides(finding({ steps: ['```\n  id\n```'] }));
    const steps = byRole(s, 'section').at(-1);
    expect(steps && textOf(steps)).toEqual(['1.', '  id']);
  });

  it('does not cut a short script over two columns', () => {
    const retest = { result: 'not-fixed', date: '2026-11-02', note: '' } as const;
    const [s] = slides(finding({ description: '', steps: ['one\ntwo\nthree'], retest }));
    expect(byRole(s, 'section').map(textOf)).toContainEqual(['1. one', 'two', 'three']);
  });

  it('does not cut a request over two columns while there is room', () => {
    const code = Array.from({ length: 14 }, (_, i) => `X-${i}: 1`);
    const [s] = slides(finding({ description: `Send\n\`\`\`\n${code.join('\n')}\n\`\`\`` }));
    expect(byRole(s, 'description').map(textOf)).toEqual([['Send', ...code]]);
  });

  it('shows up to 4 images and warns about the rest', () => {
    const [s] = slides(finding(), ev(5));
    expect(s?.elements.filter((e) => e.kind === 'image')).toHaveLength(4);
    expect(s?.warnings).toContain('1 more image(s) are not shown: 4 at most.');
  });

  it('warns that images get small from 3 images on', () => {
    expect(slides(finding(), ev(2))[0]?.warnings).toEqual([]);
    expect(slides(finding(), ev(3))[0]?.warnings).toContain(
      '3 images share the evidence area: they are small, and text in them may be hard to read. Crop them or use fewer.',
    );
  });

  it('continues long recommendation tables on numbered slides', () => {
    const recs = [1, 2, 3, 4, 5, 6].map((n) => ({
      ...newRecommendation(`r${n}`, 'sample', n, 0),
      title: `Action ${n}`,
      description: Array(6).fill('A long remediation step.').join('\n'),
      findingIds: ['f1'],
    }));
    const all = slides(finding(), [], recs);
    expect(all.length).toBeGreaterThan(1);
    expect(all[1]?.title).toBe(`VLN.07 – SQL injection (2/${all.length})`);
    expect(textOf(byRole(all[1], 'page-number')[0] as TextElement)).toEqual(['| 9']);
  });

  it('continues a long text on the next slides, with nothing cut', () => {
    const lines = Array.from({ length: 90 }, (_, i) => `Detail ${i + 1} of the issue.`);
    const all = slides(
      finding({ description: lines.join('\n'), impact: 'Data theft', references: ['CWE-89'] }),
      ev(1),
    );
    expect(all.length).toBeGreaterThan(1);
    const body = all.flatMap((s) =>
      s.elements.flatMap((e) => (e.kind === 'text' ? textOf(e) : [])),
    );
    for (const l of lines) expect(body.filter((t) => t === l)).toHaveLength(1);
    expect(body).toContain('Description (continued)');
    expect(body).toContain('CWE-89');
    expect(all.flatMap((s) => s.warnings)).toEqual([]);
  });

  it('puts the recommendations right under a short text', () => {
    const rec = { ...newRecommendation('r', 'sample', 1, 0), title: 'Fix', findingIds: ['f1'] };
    const [s] = slides(finding(), [], [rec]);
    const text = byRole(s, 'description')[0] as TextElement;
    const head = byRole(s, 'cell').find((e) => textOf(e)[0] === 'Recommendation') as TextElement;
    expect(head.y - (text.y + text.h)).toBeLessThan(0.4);
    expect(head.y).toBeGreaterThan(text.y + text.h);
  });

  it('shows the references, the reason of an adjusted severity and the retest, not the notes', () => {
    const [s] = slides(
      finding({
        references: ['OWASP A03'],
        severityOverride: { severity: 'Medium', justification: 'Internal only' },
        retest: { result: 'fixed', date: '2026-11-02', note: 'Checked on **web01**.' },
        notes: 'Private note',
      }),
    );
    const all = (s?.elements ?? []).flatMap((e) => (e.kind === 'text' ? textOf(e) : []));
    expect(all).toContain('CVSS 9.8 (Critical) → Medium. Internal only');
    expect(all).toContain('OWASP A03');
    expect(all).toContain('Fixed');
    expect(all).toContain('Retest on 2 November 2026');
    expect(all).toContain('Checked on web01.');
    expect(all.join(' ')).not.toContain('Private');
  });
});
