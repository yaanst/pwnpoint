import { describe, expect, it } from 'vitest';
import { type Finding, newFinding } from '../findings/model';
import { newRecommendation, type Recommendation } from '../recommendations/model';
import type { EvidenceRef, Slide, TextElement } from '../slides/layout';
import { SAMPLE_PROJECT } from '../slides/sample';
import { fakeMeasure } from '../slides/testing';
import { DEFAULT_THEME } from '../slides/theme';
import { buildFindingSlides } from './deck';

const finding = (patch: Partial<Finding> = {}): Finding => ({
  ...newFinding('f1', 'sample', 7, 0),
  title: 'SQL injection',
  description: 'The **q** parameter is concatenated.',
  cvss: { AV: 'N', AC: 'L', PR: 'N', UI: 'N', S: 'U', C: 'H', I: 'H', A: 'H' },
  ...patch,
});
const ev = (n: number): EvidenceRef[] =>
  Array.from({ length: n }, (_, i) => ({ id: `e${i}`, width: 1600, height: 900, caption: '' }));
const slides = (f: Finding, evidence: EvidenceRef[] = [], recs: Recommendation[] = [], first = 1) =>
  buildFindingSlides(
    { project: SAMPLE_PROJECT, finding: f, evidence, recommendations: recs },
    DEFAULT_THEME,
    fakeMeasure,
    first,
  );
const byRole = (s: Slide | undefined, role: string) =>
  (s?.elements ?? []).filter((e): e is TextElement => e.kind === 'text' && e.role === role);
const textOf = (e: TextElement) => e.paragraphs.map((p) => p.runs.map((r) => r.text).join(''));

describe('buildFindingSlides', () => {
  it('uses the report layout: running header, reference and title, page number', () => {
    const [s] = slides(finding({ status: 'draft' }), [], [], 5);
    expect(textOf(byRole(s, 'title')[0] as TextElement)).toEqual(['VLN.07 – SQL injection']);
    expect(textOf(byRole(s, 'running-header')[0] as TextElement)[0]).toContain('ACME');
    expect(textOf(byRole(s, 'page-number')[0] as TextElement)).toEqual(['| 5']);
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
    const tops = byRole(s, 'heading').map((e) => e.y);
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
    const all = slides(finding(), [], recs, 2);
    expect(all.length).toBeGreaterThan(1);
    expect(textOf(byRole(all[1], 'title')[0] as TextElement)[0]).toContain('(continued)');
    expect(textOf(byRole(all[1], 'page-number')[0] as TextElement)).toEqual(['| 3']);
  });
});
