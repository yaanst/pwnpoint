import { describe, expect, it } from 'vitest';
import { type Finding, newFinding } from '../findings/model';
import type { RectElement, Slide, TextElement } from '../slides/layout';
import { SLIDE_H, SLIDE_W } from '../slides/layout';
import { DEFAULT_THEME } from '../slides/theme';
import { lineText } from '../slides/wrap';
import { scenarioSlidesOf } from '../report/testing';
import { fakeMeasure, narrowMeasure } from '../slides/testing';
import { mix, snakeCell } from './layout';
import { findingStep, newScenario, type Scenario, techniqueStep } from './model';

const high = { AV: 'N', AC: 'L', PR: 'N', UI: 'N', S: 'U', C: 'H', I: 'N', A: 'N' } as const;
const findings = new Map<string, Finding>(
  Array.from({ length: 40 }, (_, i) => {
    const f = {
      ...newFinding(`f${i}`, 'p', i + 1, 0),
      title: `Vulnerability ${i + 1}`,
      cvss: { ...high },
    };
    return [f.id, f];
  }),
);

function scenario(n: number, title = (i: number) => `Step ${i + 1}`, gains = 'Foothold'): Scenario {
  return {
    ...newScenario('s', 'p', 2, 0),
    title: 'From guest Wi-Fi to domain admin',
    start: 'Guest Wi-Fi',
    goal: 'Domain admin',
    context: 'Internal test, **two days**.',
    steps: Array.from({ length: n }, (_, i) => {
      const step =
        i % 2 === 0
          ? findingStep(`st${i}`, `f${i}`)
          : { ...techniqueStep(`st${i}`), technique: title(i), mitreId: 'T1110.003' };
      return { ...step, gains, chainBreaker: i === 0 };
    }),
  };
}

/** The boxes of the attack path: outlined, but not the frame around it nor table cells. */
const nodes = (s: Slide) => {
  const from = s.elements.findIndex((e) => e.kind === 'text' && e.role === 'main-scenario');
  return s.elements.filter(
    (e, i): e is RectElement => from >= 0 && i > from && e.kind === 'rect' && !!e.stroke,
  );
};
const texts = (s: Slide, role: string) =>
  s.elements.filter((e): e is TextElement => e.kind === 'text' && e.role === role);
const textOf = (e: TextElement | undefined) =>
  e?.lines.map((l) => lineText(l.line)).join(' ') ?? '';
const inside = (s: Slide) =>
  s.elements.every((e) =>
    e.kind === 'line'
      ? Math.max(e.x1, e.x2) <= SLIDE_W && Math.max(e.y1, e.y2) <= SLIDE_H
      : e.x >= 0 && e.y >= 0 && e.x + e.w <= SLIDE_W + 1e-6 && e.y + e.h <= SLIDE_H + 1e-6,
  );
const overlap = (a: RectElement, b: RectElement) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('snakeCell', () => {
  it('fills rows left to right, then right to left', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((i) => snakeCell(i, 3))).toEqual([
      { row: 0, col: 0 },
      { row: 0, col: 1 },
      { row: 0, col: 2 },
      { row: 1, col: 2 },
      { row: 1, col: 1 },
      { row: 1, col: 0 },
      { row: 2, col: 0 },
    ]);
  });
});

const slidesFor = (s: Scenario, theme = DEFAULT_THEME, measure = fakeMeasure) =>
  scenarioSlidesOf(s, [...findings.values()], { theme, measure });
/** Text sizes in the attack path. */
const sizes = (slides: Slide[]) =>
  slides.flatMap((s) => texts(s, 'step-title').map((e) => e.sizePt));

describe('scenario slides', () => {
  for (const n of [1, 3, 6, 10, 15, 20, 40]) {
    it(`lays out ${n} steps without overlap, inside the slide`, () => {
      const out = slidesFor(scenario(n));
      expect(out.flatMap(nodes)).toHaveLength(n + 2); // and the starting position and the goal
      for (const s of out) {
        expect(inside(s)).toBe(true);
        const ns = nodes(s);
        ns.forEach((a, i) => ns.slice(i + 1).forEach((b) => expect(overlap(a, b)).toBe(false)));
        expect(s.elements.filter((e) => e.kind === 'line' && e.arrowEnd)).toHaveLength(
          Math.max(0, ns.length - 1),
        );
      }
      expect(Math.min(...sizes(out))).toBeGreaterThanOrEqual(DEFAULT_THEME.minFontPt);
      expect(out.flatMap((s) => s.warnings)).toEqual([]);
    });
  }

  it('keeps 3 steps and the two ends on one row', () => {
    const out = slidesFor(scenario(3), DEFAULT_THEME, narrowMeasure);
    expect(out).toHaveLength(1);
    expect(new Set(nodes(out[0] as Slide).map((r) => r.y)).size).toBe(1);
  });

  it('shows tags, titles, gains, both ends and the fixes that break the chain', () => {
    const [s] = slidesFor(scenario(3)) as [Slide];
    expect(texts(s, 'step-tag').map(textOf)).toEqual([
      'Starting position',
      '1. VLN.01 · High · Chain breaker',
      '2. Technique · T1110.003',
      '3. VLN.03 · High',
      'Goal',
    ]);
    expect(textOf(texts(s, 'step-title')[0])).toBe('Vulnerability 1');
    expect(textOf(texts(s, 'step-gains')[0])).toBe('→ Foothold');
    expect(textOf(texts(s, 'start')[0])).toBe('Guest Wi-Fi');
    expect(textOf(texts(s, 'goal')[0])).toBe('Domain admin');
    expect(texts(s, 'heading').map(textOf)).toEqual(['Break the chain']);
    expect(textOf(texts(s, 'fixes')[0])).toBe('1. VLN.01 Vulnerability 1');
  });

  it('uses the title given to a step in this scenario', () => {
    const s = scenario(1);
    const [step] = s.steps;
    const [slide] = slidesFor({ ...s, steps: step ? [{ ...step, title: 'Read the wiki' }] : [] });
    expect(textOf(texts(slide as Slide, 'step-title')[0])).toBe('Read the wiki');
  });

  it('continues a long chain on numbered slides, with the fixes on the last one', () => {
    const long = (i: number) =>
      `A very long technique name number ${i + 1} that wraps on several lines`;
    const out = slidesFor(scenario(12, long, 'Credentials of a privileged service account'));
    expect(out.length).toBeGreaterThan(1);
    const [first, second] = out as [Slide, Slide];
    expect(textOf(texts(first, 'continued')[0])).toBe('Continued on the next slide →');
    expect(first.title).toMatch(/^SCN\.02 – From guest Wi-Fi to domain admin \(1\/\d\)$/);
    expect(textOf(texts(second, 'path-ends')[0])).toBe('← Continued from the previous slide');
    expect(texts(first, 'fixes')).toHaveLength(0);
    expect(texts(out.at(-1) as Slide, 'fixes')).toHaveLength(1);
    const numbers = out.flatMap((s) => texts(s, 'step-tag').map((e) => parseInt(textOf(e), 10)));
    expect(numbers.filter((n) => !Number.isNaN(n))).toEqual(
      Array.from({ length: 12 }, (_, i) => i + 1),
    );
  });

  it('puts a long description and long rationales on their own slide, uncut', () => {
    const words = Array.from({ length: 600 }, (_, i) => `word${i}`).join(' ');
    const out = slidesFor({ ...scenario(3), context: words, exploitabilityRationale: words });
    expect(out.length).toBeGreaterThan(1);
    expect(nodes(out[0] as Slide)).toHaveLength(0);
    const all = out.flatMap((s) => texts(s, 'section').map(textOf)).join(' ');
    expect(all.match(/word599\b/g)).toHaveLength(2);
    expect(out.every(inside)).toBe(true);
  });

  it('respects a larger theme minimum font size', () => {
    const out = slidesFor(scenario(6), { ...DEFAULT_THEME, minFontPt: 14 });
    const all = out.flatMap((s) =>
      s.elements.flatMap((e) => (e.kind === 'text' ? [e.sizePt] : [])),
    );
    expect(Math.min(...all)).toBe(14);
  });

  it('cuts a step that no slide could hold, and says which', () => {
    const s = scenario(3, () => 'Endless '.repeat(2000));
    const out = slidesFor(s);
    expect(out.every(inside)).toBe(true);
    expect(out.flatMap((x) => x.warnings)).toContain('Step 2 is too long for its box. Shorten it.');
  });

  it('shows a deleted vulnerability as a dashed box and warns', () => {
    const s = scenario(3);
    const steps = s.steps.map((st, i) => (i === 2 ? { ...st, findingId: 'gone' } : st));
    const [slide] = slidesFor({ ...s, steps }) as [Slide];
    expect(nodes(slide)[3]?.dashed).toBe(true);
    expect(textOf(texts(slide, 'step-tag')[3])).toBe('3. Missing vulnerability');
    expect(slide.warnings).toEqual(['Step 3 points to a deleted vulnerability.']);
  });

  it('says that there are no steps instead of showing an empty box', () => {
    const out = slidesFor({ ...scenario(0) }, { ...DEFAULT_THEME, language: 'fr' });
    expect(out).toHaveLength(1);
    expect(textOf(texts(out[0] as Slide, 'empty')[0])).toBe(
      'Position de départ : Guest Wi-Fi  →  Objectif : Domain admin Aucun chemin d’attaque n’est décrit pour ce scénario.',
    );
  });
});

describe('mix', () => {
  it('blends two colours', () => {
    expect(mix('#ffffff', '#000000', 0.5)).toBe('#808080');
    expect(mix('#102030', '#102030', 0.3)).toBe('#102030');
  });
});
