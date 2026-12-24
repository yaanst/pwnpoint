import { describe, expect, it } from 'vitest';
import { buildPptx } from '../export/pptx';
import { unzipStored } from '../export/zip';
import { type Finding, newFinding, type Project } from '../findings/model';
import { newRecommendation, type Recommendation } from '../recommendations/model';
import { findingStep, newScenario, type Scenario, techniqueStep } from '../scenarios/model';
import type { EvidenceRef, Slide } from '../slides/layout';
import { SLIDE_H, SLIDE_W } from '../slides/layout';
import { fakeMeasure } from '../slides/testing';
import { DEFAULT_THEME } from '../slides/theme';
import { lineText } from '../slides/wrap';
import { buildReportDeck, type ReportInput, slidesOf } from './deck';
import { EMPTY_MISSION } from './mission';

/** What the previews show is what the report has, and nothing leaves the slides. */

const long = (n: number, tag: string) =>
  Array.from({ length: n }, (_, i) => `${tag}${i} explains **one more** detail`).join('. ');

const finding = (id: string, number: number, patch: Partial<Finding> = {}): Finding => ({
  ...newFinding(id, 'p', number, 0),
  title: `Vulnerability ${number}`,
  description: 'Short.',
  status: 'validated',
  cvssRated: true,
  cvss: { AV: 'N', AC: 'L', PR: 'N', UI: 'N', S: 'U', C: 'H', I: 'H', A: 'H' },
  ...patch,
});
const images = (id: string, n: number): EvidenceRef[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `${id}-${i}`,
    width: i % 2 ? 400 : 1920,
    height: i % 2 ? 1600 : 400,
    caption: i === 2 ? '' : long(12, 'caption'),
  }));
const rec = (n: number, patch: Partial<Recommendation> = {}): Recommendation => ({
  ...newRecommendation(`r${n}`, 'p', n, 0, 'HAR'),
  title: `Action ${n}`,
  findingIds: ['a', 'b'],
  ...patch,
});

function stress(language: 'en' | 'fr'): ReportInput {
  const project: Project = {
    id: 'p',
    name: 'Stress',
    nextFindingNumber: 9,
    createdAt: 0,
    mission: {
      ...EMPTY_MISSION,
      language,
      client: long(5, 'client'),
      scope: long(200, 'scope'),
      comments: `- ${long(80, 'comment')}\n- end`,
      strengths: Array.from({ length: 40 }, (_, i) => long(3, `strength${i}-`)),
      securityLevelReason: long(40, 'reason'),
    },
  };
  const findings = [
    finding('a', 1, {
      title: long(20, 'title'),
      description: long(150, 'description'),
      impact: `- ${long(60, 'impact')}\n- short`,
      assets: Array.from({ length: 60 }, (_, i) => `server-${i}.example.com`),
      steps: Array.from({ length: 30 }, (_, i) => long(3, `step${i}-`)),
      references: ['x'.repeat(400)],
      severityOverride: { severity: 'Low', justification: long(20, 'why') },
      retest: { result: 'partial', date: '2026-11-02', note: long(20, 'retest') },
    }),
    finding('b', 2, { evidenceCaption: long(30, 'group') }),
    finding('c', 3, {
      description: '',
      steps: [
        `Send\n\`\`\`\n${Array.from({ length: 70 }, (_, i) => (i % 9 ? `${' '.repeat(i % 7)}X-${i}: ${'v'.repeat(i * 5)}` : '')).join('\n')}\n\`\`\``,
      ],
    }),
    finding('d', 4, { status: 'draft' }),
  ];
  const steps = Array.from({ length: 20 }, (_, i) =>
    i % 2
      ? {
          ...findingStep(`s${i}`, 'abcd'[i % 4] ?? 'a'),
          gains: long(3, 'gain'),
          chainBreaker: true,
        }
      : { ...techniqueStep(`s${i}`), technique: long(2, 'technique'), note: long(9, 'note') },
  );
  const scenario = (n: number, patch: Partial<Scenario>): Scenario => ({
    ...newScenario(`s${n}`, 'p', n, 0),
    title: long(4, 'scenario'),
    start: long(6, 'start'),
    goal: long(6, 'goal'),
    exploitability: 4,
    impact: 4,
    ...patch,
  });
  const scenarios = [
    scenario(1, { steps, context: long(200, 'context'), impactRationale: long(90, 'rationale') }),
    scenario(2, {
      steps: steps.slice(0, 5).map((s, i) => ({ ...s, next: i < 3 ? [`s${i + 1}`, 's4'] : [] })),
    }),
    scenario(3, { steps: steps.map((s, i) => ({ ...s, next: i < 18 ? ['s18', 's19'] : [] })) }),
    scenario(4, { steps: [] }),
    ...Array.from({ length: 25 }, (_, i) => scenario(5 + i, { steps: steps.slice(0, 2) })),
  ];
  const recommendations = [
    rec(1, { description: long(300, 'fix'), title: long(40, 'action') }),
    ...Array.from({ length: 30 }, (_, i) =>
      rec(i + 2, { complexity: 1, workload: 1, cost: 1, priority: 3 }),
    ),
    rec(40),
  ];
  const evidence = new Map([
    ['a', images('a', 1)],
    ['b', images('b', 7)],
    ['c', images('c', 2)],
  ]);
  return { project, findings, scenarios, recommendations, evidence };
}

const build = (input: ReportInput) => buildReportDeck(input, DEFAULT_THEME, fakeMeasure);
const squash = (t: string) => t.replace(/\s+/g, '');
const drawn = (s: Slide) =>
  s.elements
    .flatMap((e) => (e.kind === 'text' ? e.lines.map((l) => lineText(l.line)) : []))
    .join('');
const unescape = (t: string) =>
  t
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, '&');

/** The same audit after a long retest: every state, notes and screenshots of the retest. */
function retested(input: ReportInput): ReportInput {
  const findings = [
    ...(input.findings ?? []).map((f) =>
      f.id === 'b'
        ? { ...f, retest: { result: 'fixed' as const, date: '2026-11-03', note: '' } }
        : f,
    ),
    ...Array.from({ length: 40 }, (_, i) =>
      finding(`x${i}`, 10 + i, {
        title: long(i % 6, 'more') || 'x',
        retest: {
          result: (['fixed', 'not-fixed', 'not-tested'] as const)[i % 3] ?? 'fixed',
          date: '',
          note: i % 4 ? '' : long(30, 'checked'),
        },
      }),
    ),
  ];
  return {
    ...input,
    kind: 'retest',
    findings,
    project: {
      ...input.project,
      mission: {
        ...EMPTY_MISSION,
        ...input.project.mission,
        retestSummary: long(120, 'conclusion'),
      },
    },
    evidence: new Map([['a', images('a', 6).map((e, i) => ({ ...e, retest: i > 0 }))]]),
  };
}

for (const [language, kind] of [
  ['en', 'audit'],
  ['fr', 'audit'],
  ['en', 'retest'],
  ['fr', 'retest'],
] as const) {
  describe(`${kind} report with a lot of content (${language})`, () => {
    const input = kind === 'retest' ? retested(stress(language)) : stress(language);
    const deck = build(input);

    it('keeps every element on its slide, and the content above the footer', () => {
      const outside = deck.slides.flatMap((s, i) =>
        s.elements.flatMap((e) => {
          const [x1, y1, x2, y2] =
            e.kind === 'line'
              ? [
                  Math.min(e.x1, e.x2),
                  Math.min(e.y1, e.y2),
                  Math.max(e.x1, e.x2),
                  Math.max(e.y1, e.y2),
                ]
              : [e.x, e.y, e.x + e.w, e.y + e.h];
          const footer = y1 >= 7.05;
          const ok = x1 >= -1e-6 && y1 >= 0 && x2 <= SLIDE_W + 1e-6;
          return ok && y2 <= (footer ? SLIDE_H : 7.05) ? [] : [{ slide: i + 1, title: s.title, e }];
        }),
      );
      expect(outside).toEqual([]);
    });

    it('draws text inside its box and never under the minimum size', () => {
      for (const s of deck.slides) {
        for (const e of s.elements) {
          if (e.kind !== 'text') continue;
          expect(e.sizePt).toBeGreaterThanOrEqual(DEFAULT_THEME.minFontPt);
          expect(e.lines.length * (e.sizePt / 72) * 1.25).toBeLessThanOrEqual(e.h + 1e-3);
        }
      }
    });

    it('writes in the .pptx the very text the preview draws', () => {
      const file = buildPptx(
        deck.slides,
        {},
        {
          title: 't',
          lang: 'en-US',
          headingFont: 'Calibri',
          bodyFont: 'Calibri',
          created: new Date(0),
        },
      );
      const files = unzipStored(file);
      deck.slides.forEach((s, i) => {
        const xml = new TextDecoder().decode(files.get(`ppt/slides/slide${i + 1}.xml`));
        const text = [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join('');
        expect(squash(unescape(text))).toBe(squash(drawn(s)));
      });
    });

    it.runIf(kind === 'audit')(
      'cuts no text of a vulnerability but its long captions and title',
      () => {
        const slides = slidesOf(deck, 'finding', 'a').map((p) => p.slide);
        const cut = slides.flatMap((s) =>
          s.elements.flatMap((e) => (e.kind === 'text' && e.hiddenLines ? [e.role] : [])),
        );
        expect(new Set(cut)).toEqual(new Set(['caption', 'running-header', 'title']));
        const all = squash(slides.map(drawn).join(''));
        for (const last of ['description149', 'impact59', 'server-59', 'step29-2', 'retest19']) {
          expect(all).toContain(last);
        }
        expect(all).toContain('fix299'); // the recommendation's description
      },
    );

    it('says so on every slide where something is cut', () => {
      for (const s of deck.slides) {
        const cut = s.elements.some((e) => e.kind === 'text' && e.hiddenLines > 0);
        if (cut) expect(s.warnings.length).toBeGreaterThan(0);
      }
    });
  });
}

describe('previews', () => {
  const input = stress('en');
  const report = build(input);

  it('are the slides of the report, page numbers included', () => {
    // An editor builds the same deck with its own copy of the record.
    const again = build(structuredClone({ ...input, draftId: 'b' }));
    expect(slidesOf(again, 'finding', 'b')).toEqual(slidesOf(report, 'finding', 'b'));
    expect(slidesOf(again, 'scenario', 's1')).toEqual(slidesOf(report, 'scenario', 's1'));
    const [first] = slidesOf(report, 'finding', 'b');
    expect(first && report.slides[first.page - 1]).toBe(first?.slide);
  });

  it('show a draft only when it is the one being edited', () => {
    expect(slidesOf(report, 'finding', 'd')).toEqual([]);
    expect(slidesOf(build({ ...input, draftId: 'd' }), 'finding', 'd')).toHaveLength(1);
  });
});
