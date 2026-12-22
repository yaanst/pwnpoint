import { describe, expect, it, vi } from 'vitest';
import type { LineElement, RectElement, Slide } from '../slides/layout';
import { scenarioMarkdown } from '../export/markdown';
import { scenarioSlidesOf, texts } from '../report/testing';
import { newScenario, type Scenario, type ScenarioStep, techniqueStep } from './model';

const flags = vi.hoisted(() => ({ scenarioBranches: true }));
vi.mock('../flags', () => ({ isEnabled: (f: 'scenarioBranches') => flags[f] }));

const step = (id: string, technique: string, next?: string[]): ScenarioStep => ({
  ...techniqueStep(id),
  technique,
  gains: 'Access',
  ...(next ? { next } : {}),
});
const scenario = (steps: ScenarioStep[]): Scenario => ({
  ...newScenario('s', 'p', 1, 0),
  title: 'Two ways in',
  steps,
});
// Step boxes are the outlined rectangles drawn after the title of the attack path.
const nodes = (s: Slide) => {
  const from = s.elements.findIndex((e) => e.kind === 'text' && e.role === 'main-scenario');
  return s.elements.filter((e, i): e is RectElement => i > from && e.kind === 'rect' && !!e.stroke);
};
const arrows = (s: Slide) =>
  s.elements.filter((e): e is LineElement => e.kind === 'line' && !!e.arrowEnd);

// Phishing → Domain user → Domain admin, and Exposed RDP → Domain admin.
const twoRoutes = () =>
  scenario([
    step('phish', 'Phishing', ['user']),
    step('rdp', 'Exposed RDP', ['admin']),
    step('user', 'Domain user', ['admin']),
    { ...step('admin', 'Domain admin', []), chainBreaker: true },
  ]);

describe('branching scenario layout', () => {
  it('draws the steps in columns, left to right, with one arrow per link', () => {
    flags.scenarioBranches = true;
    const slides = scenarioSlidesOf(twoRoutes());
    expect(slides).toHaveLength(1);
    const slide = slides[0] as Slide;
    const [phish, rdp, user, admin] = nodes(slide);
    expect(phish?.x).toBe(rdp?.x); // both are starting steps
    expect(user?.x).toBeGreaterThan(phish?.x ?? 0);
    expect(admin?.x).toBeGreaterThan(user?.x ?? 0);
    expect(arrows(slide)).toHaveLength(3);
    // RDP → admin skips the "Domain user" column: it goes round that step, never through it.
    const segments = slide.elements.filter((e): e is LineElement => e.kind === 'line');
    for (const l of segments) {
      if (!user) break;
      const crossesX = Math.max(l.x1, l.x2) > user.x && Math.min(l.x1, l.x2) < user.x + user.w;
      const crossesY = Math.max(l.y1, l.y2) > user.y && Math.min(l.y1, l.y2) < user.y + user.h;
      expect(crossesX && crossesY).toBe(false);
    }
    // Every arrow goes from the right edge of a node to the left edge of a later one.
    for (const a of arrows(slide)) expect(a.x2).toBeGreaterThan(a.x1);
    expect(slide.warnings).toEqual([]);
  });

  it('keeps the snake layout for a plain chain, and while the feature is off', () => {
    const chain = scenario([step('a', 'A'), step('b', 'B'), step('c', 'C')]);
    expect(arrows(scenarioSlidesOf(chain)[0] as Slide)).toHaveLength(2);
    flags.scenarioBranches = false;
    const off = scenarioSlidesOf(twoRoutes());
    expect(arrows(off[0] as Slide)).toHaveLength(3); // the 4 steps as a chain
    flags.scenarioBranches = true;
  });

  it('links the starting position to every first step and every last step to the goal', () => {
    flags.scenarioBranches = true;
    const [slide] = scenarioSlidesOf({ ...twoRoutes(), start: 'Internet', goal: 'Payroll' });
    const [start, phish, rdp, , , goal] = nodes(slide as Slide);
    expect(arrows(slide as Slide)).toHaveLength(3 + 2 + 1);
    expect(start?.x).toBeLessThan(phish?.x ?? 0);
    expect(phish?.x).toBe(rdp?.x);
    expect(goal?.x).toBe(Math.max(...nodes(slide as Slide).map((n) => n.x)));
  });

  it('lists the steps with where they lead when the graph cannot fit', () => {
    flags.scenarioBranches = true;
    // Twelve alternative first steps stacked in one column cannot fit.
    const wide = scenario([
      ...Array.from({ length: 12 }, (_, i) => step(`s${i}`, `Way in ${i + 1}`, ['goal'])),
      step('goal', 'Domain admin', []),
    ]);
    const slides = scenarioSlidesOf(wide);
    expect(slides.flatMap(nodes)).toHaveLength(13);
    expect(slides.flatMap(arrows)).toHaveLength(0);
    expect(slides[0]?.warnings[0]).toMatch(/branches do not fit as a diagram/);
    const gains = slides.flatMap((s) =>
      texts(s, 'step-gains').map((e) => e.paragraphs[0]?.runs.map((r) => r.text).join('')),
    );
    expect(gains[0]).toBe('→ Access (leads to 13)');
    expect(gains[12]).toBe('→ Access (leads to goal)');
  });

  it('says where each step leads in Markdown', () => {
    flags.scenarioBranches = true;
    const md = scenarioMarkdown(twoRoutes(), new Map(), 'en');
    expect(md).toContain('1. **Technique: Phishing** → Gains: Access (leads to: 3)');
    expect(md).toContain('2. **Technique: Exposed RDP** → Gains: Access (leads to: 4)');
    expect(md).toContain('(leads to: goal)');
    expect(scenarioMarkdown(twoRoutes(), new Map(), 'fr')).toContain('(mène à: 3)');
  });
});
