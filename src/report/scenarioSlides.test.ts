import { describe, expect, it } from 'vitest';
import { newFinding, type Project } from '../findings/model';
import { newScenario, type Scenario, techniqueStep } from '../scenarios/model';
import type { Slide } from '../slides/layout';
import { fakeMeasure } from '../slides/testing';
import { DEFAULT_THEME } from '../slides/theme';
import { buildReportDeck, slidesOf } from './deck';
import { EMPTY_MISSION } from './mission';

const project: Project = {
  id: 'p',
  name: 'ACME',
  nextFindingNumber: 2,
  createdAt: 0,
  mission: { ...EMPTY_MISSION },
};
const step = (id: string, technique: string, next?: string[]) => ({
  ...techniqueStep(id),
  technique,
  ...(next ? { next } : {}),
});
/** Two ways in that meet at the end. */
const branches: Scenario = {
  ...newScenario('s', 'p', 1, 0),
  title: 'Two ways in',
  exploitability: 4,
  impact: 4,
  steps: [
    step('a', 'Phishing', ['c']),
    step('b', 'Exposed RDP', ['d']),
    step('c', 'Domain user', ['d']),
    { ...step('d', 'Domain admin'), chainBreaker: true, note: 'Tier the admin accounts.' },
  ],
};
const slidesFor = (s: Scenario) =>
  slidesOf(
    buildReportDeck({ project, scenarios: [s] }, DEFAULT_THEME, fakeMeasure),
    'scenario',
    's',
  ).map((x) => x.slide);
const listed = (slides: Slide[]) =>
  slides.some((s) => s.warnings.some((w) => /do not fit as a diagram/.test(w)));

describe('scenario slides', () => {
  it('draws the branches on one slide when there is room', () => {
    const slides = slidesFor(branches);
    expect(slides).toHaveLength(1);
    expect(listed(slides)).toBe(false);
  });

  it('gives the path its own slide rather than turning the diagram into a list', () => {
    const words = (n: number) => Array.from({ length: n }, () => 'explained').join(' ');
    // Every mix of ratings and fixes that still share the slide with the path.
    for (const ratings of [40, 70, 100]) {
      for (const fixes of [40, 80, 120, 160]) {
        const slides = slidesFor({
          ...branches,
          exploitabilityRationale: words(ratings),
          impactRationale: words(ratings),
          steps: branches.steps.map((s) => (s.chainBreaker ? { ...s, note: words(fixes) } : s)),
        });
        expect(listed(slides), `${ratings} words of ratings, ${fixes} of fixes`).toBe(false);
      }
    }
  });
});

describe('cut text', () => {
  it('is reported next to other warnings', () => {
    const f = {
      ...newFinding('f', 'p', 1, 0),
      title: Array.from({ length: 80 }, () => 'overlong').join(' '),
      status: 'validated' as const,
    };
    const deck = buildReportDeck(
      { project, scenarios: [], findings: [f] },
      DEFAULT_THEME,
      fakeMeasure,
    );
    const warnings = slidesOf(deck, 'finding', 'f').flatMap((x) => x.slide.warnings);
    expect(warnings.join('\n')).toMatch(/no description/);
    expect(warnings.join('\n')).toMatch(/too long|shorten/i);
  });
});
