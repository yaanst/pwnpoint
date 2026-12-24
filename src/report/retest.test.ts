import { describe, expect, it } from 'vitest';
import { type Finding, newFinding, type Project, type RetestResult } from '../findings/model';
import { newRecommendation } from '../recommendations/model';
import { findingStep, newScenario, type Scenario, techniqueStep } from '../scenarios/model';
import type { Slide } from '../slides/layout';
import { fakeMeasure } from '../slides/testing';
import { DEFAULT_THEME } from '../slides/theme';
import { reportChecks } from './checks';
import { buildReportDeck, type ReportInput, slidesOf } from './deck';
import { retestMarkdown } from './exportReport';
import { EMPTY_MISSION, type MissionDetails } from './mission';
import { hasRetest, retestView, scenarioAfter } from './retest';
import { allText } from './testing';

const finding = (id: string, number: number, result?: RetestResult, note = ''): Finding => ({
  ...newFinding(id, 'p', number, 0),
  title: `Title ${id}`,
  description: `Original text ${id}`,
  status: 'validated',
  cvssRated: true,
  cvss: { AV: 'N', AC: 'L', PR: 'N', UI: 'N', S: 'U', C: 'H', I: 'H', A: 'H' },
  ...(result ? { retest: { result, date: '2026-11-02', note } } : {}),
});
const scenario = (n: number, ids: string[], patch: Partial<Scenario> = {}): Scenario => ({
  ...newScenario(`s${n}`, 'p', n, 0),
  title: `Scenario ${n}`,
  steps: ids.map((id, i) => (id ? findingStep(`${n}-${i}`, id) : techniqueStep(`${n}-${i}`))),
  exploitability: 5,
  impact: 5,
  ...patch,
});
const project: Project = {
  id: 'p',
  name: 'ACME',
  nextFindingNumber: 9,
  createdAt: 0,
  mission: {
    ...EMPTY_MISSION,
    client: 'ACME',
    product: 'Portal',
    from: '2026-10-01',
    to: '2026-10-05',
  },
};

describe('a scenario after the retest', () => {
  const byId = (...list: Finding[]) => new Map(list.map((f) => [f.id, f]));

  it('is broken by one fixed step of a chain, not by a partial fix', () => {
    const chain = scenario(1, ['a', '', 'b']);
    expect(scenarioAfter(chain, byId(finding('a', 1), finding('b', 2, 'fixed'))).state).toBe(
      'broken',
    );
    const partial = scenarioAfter(chain, byId(finding('a', 1, 'partial'), finding('b', 2)));
    expect(partial.state).toBe('possible');
    expect(partial.open.map((f) => f.id)).toEqual(['a', 'b']);
  });

  it('still works when another path avoids the fixed steps', () => {
    // a or b, then c.
    const steps = scenario(1, ['a', 'b', 'c']).steps.map((s, i) => ({
      ...s,
      next: i < 2 ? ['1-2'] : [],
    }));
    const branched = scenario(1, [], { steps });
    const open = finding('c', 3);
    const one = byId(finding('a', 1, 'fixed'), finding('b', 2), open);
    expect(scenarioAfter(branched, one).state).toBe('reduced');
    const both = byId(finding('a', 1, 'fixed'), finding('b', 2, 'fixed'), open);
    expect(scenarioAfter(branched, both).state).toBe('broken');
  });

  it('is possible without steps or when its vulnerabilities are gone', () => {
    expect(scenarioAfter(scenario(1, []), byId()).state).toBe('possible');
    expect(scenarioAfter(scenario(1, ['gone']), byId()).state).toBe('possible');
  });
});

describe('retestView', () => {
  const low = { exploitability: 1, impact: 1 } as const;
  it('works out the level from the scenarios still possible', () => {
    const findings = [finding('a', 1, 'fixed'), finding('b', 2, 'not-fixed')];
    const view = (scenarios: Scenario[]) =>
      retestView({ findings, scenarios, recommendations: [] });
    expect(view([scenario(1, ['a']), scenario(2, ['b'], low)])).toMatchObject({
      before: 'Unsatisfactory',
      after: 'Satisfactory',
    });
    expect(view([scenario(1, ['a'])]).after).toBe('Satisfactory');
    expect(view([scenario(1, ['b'])]).after).toBe('Unsatisfactory');
    // What still works is not rated: no level is claimed.
    const { exploitability: _e, impact: _i, ...unrated } = scenario(2, ['b']);
    expect(view([scenario(1, ['a']), unrated as Scenario]).after).toBeNull();
    expect(view([]).before).toBeNull();
  });

  it('puts what is open first, and keeps the actions that are left', () => {
    const findings = [
      finding('a', 1, 'fixed'),
      finding('b', 2),
      finding('c', 3, 'not-fixed'),
      { ...finding('d', 4, 'not-fixed'), status: 'draft' as const },
    ];
    const recs = [
      { ...newRecommendation('r1', 'p', 1, 0), findingIds: ['a'] },
      { ...newRecommendation('r2', 'p', 2, 0), findingIds: ['a', 'c'] },
    ];
    const view = retestView({ findings, scenarios: [], recommendations: recs });
    expect(view.findings.map((f) => f.id)).toEqual(['c', 'b', 'a']);
    expect(view.counts).toEqual({ fixed: 1, partial: 0, 'not-fixed': 1, 'not-tested': 1 });
    expect(view.actions.map((r) => r.id)).toEqual(['r2']);
    expect([view.from, view.to]).toEqual(['2026-11-02', '2026-11-02']);
  });

  it('there is a retest once a validated vulnerability was really retested', () => {
    expect(hasRetest([finding('a', 1), finding('b', 2, 'not-tested')])).toBe(false);
    expect(hasRetest([{ ...finding('a', 1, 'fixed'), status: 'draft' }])).toBe(false);
    expect(hasRetest([finding('a', 1, 'fixed')])).toBe(true);
  });
});

describe('the retest report', () => {
  const input: ReportInput = {
    kind: 'retest',
    project: {
      ...project,
      mission: { ...EMPTY_MISSION, ...project.mission, retestSummary: 'Most fixes hold.' },
    },
    findings: [
      finding('a', 1, 'fixed'),
      finding('b', 2, 'not-fixed', 'The payload still works.'),
      finding('c', 3),
    ],
    scenarios: [scenario(1, ['a', 'b'])],
    recommendations: [
      { ...newRecommendation('r1', 'p', 1, 0), title: 'Patch A', findingIds: ['a'] },
      { ...newRecommendation('r2', 'p', 2, 0), title: 'Patch B', findingIds: ['b'] },
    ],
    evidence: new Map([
      [
        'b',
        [
          { id: 'e1', width: 10, height: 10, caption: 'Before' },
          { id: 'e2', width: 10, height: 10, caption: 'After', retest: true },
        ],
      ],
    ]),
  };
  const deck = buildReportDeck(input, DEFAULT_THEME, fakeMeasure);
  const text = deck.slides.map((s: Slide) => allText(s)).join('\n');

  it('has only what the retest changed', () => {
    expect(deck.sections.map((s) => s.section)).toEqual([
      'retest',
      'scenarios',
      'vulnerabilities',
      'recommendations',
    ]);
    expect(allText(deck.slides[0])).toContain('Retest report');
    expect(allText(deck.slides[0])).toContain('2 November 2026');
    for (const t of [
      'Most fixes hold.',
      'No longer possible',
      'The payload still works.',
      'Patch B',
    ]) {
      expect(text).toContain(t);
    }
    for (const t of ['Original text', 'Patch A']) expect(text).not.toContain(t);
    // Fixed without a note, and not retested: in the table only.
    expect(slidesOf(deck, 'finding', 'a')).toEqual([]);
    expect(slidesOf(deck, 'finding', 'c')).toEqual([]);
  });

  it('shows the screenshots of the retest, and the audit report the others', () => {
    const captions = (kind: 'audit' | 'retest') =>
      slidesOf(buildReportDeck({ ...input, kind }, DEFAULT_THEME, fakeMeasure), 'finding', 'b')
        .map((p) => allText(p.slide))
        .join();
    expect(captions('retest')).toContain('After');
    expect(captions('retest')).not.toContain('Before');
    expect(captions('audit')).toContain('Before');
    expect(captions('audit')).not.toContain('After');
  });

  const levelChecks = (mission: Partial<MissionDetails>, kind: 'audit' | 'retest' = 'retest') =>
    reportChecks({
      scenarios: input.scenarios,
      findings: input.findings ?? [],
      recommendations: [],
      kind,
      project: { ...project, mission: { ...EMPTY_MISSION, ...mission } },
    })
      .filter((c) => /severe|level/.test(c.id))
      .map((c) => `${c.level} ${c.id}`);

  it('blocks a level that looks too good for what is still open, until it is explained', () => {
    expect(levelChecks({})).toEqual(['blocker retest-severe']);
    expect(levelChecks({}, 'audit')).toEqual(['todo retest-severe']);
    expect(levelChecks({ retestLevel: 'Satisfactory' })).toContain('blocker retest-severe');
    expect(levelChecks({ retestLevel: 'Satisfactory', retestLevelNote: 'Isolated lab' })).toEqual(
      [],
    );
  });

  it('asks for the level after the retest when the auditor chose the one of the audit', () => {
    const own = { securityLevel: 'Pass', securityLevelNote: 'Isolated lab' } as const;
    expect(levelChecks(own)).toEqual(['blocker retest-level']);
    const view = (mission: Partial<MissionDetails>) =>
      retestView({
        ...input,
        recommendations: [],
        findings: input.findings ?? [],
        mission: { ...EMPTY_MISSION, ...mission },
      });
    expect(view(own)).toMatchObject({ before: 'Pass', after: null });
    expect(view({ ...own, retestLevel: 'Satisfactory' })).toMatchObject({
      before: 'Pass',
      after: 'Satisfactory',
    });
    // A choice against the scenarios without a reason is not used.
    expect(view({ retestLevel: 'Unsatisfactory' })).toMatchObject({
      after: 'Satisfactory',
      afterStatus: { unexplained: true },
    });
  });

  it('prints why the auditor chose the level after the retest', () => {
    const mission = {
      ...EMPTY_MISSION,
      retestLevel: 'Pass' as const,
      retestLevelNote: 'One flaw left.',
    };
    const own = buildReportDeck(
      { ...input, project: { ...project, mission } },
      DEFAULT_THEME,
      fakeMeasure,
    );
    expect(allText(own.slides[2] as (typeof own.slides)[number])).toContain(
      'Set by the auditors (attack scenarios alone: Satisfactory): One flaw left.',
    );
  });

  it('has its own checks', () => {
    const base = {
      kind: 'retest' as const,
      project,
      scenarios: [],
      recommendations: [],
      findings: [finding('a', 1, 'not-fixed'), finding('b', 2)],
    };
    expect(reportChecks(base).map((c) => c.id)).toEqual(['retest-missing', 'retest-note:a']);
    const none = reportChecks({ ...base, findings: [finding('a', 1)] });
    expect(none.filter((c) => c.id.startsWith('retest'))).toEqual([]);
  });

  it('exports the same content as Markdown', () => {
    const file = retestMarkdown(
      {
        theme: DEFAULT_THEME,
        findings: input.findings ?? [],
        scenarios: input.scenarios,
        recommendations: input.recommendations ?? [],
        evidence: new Map(),
      },
      input.project,
    );
    expect(file.fileName).toBe('ACME-retest-report.md');
    expect(file.text).toContain('# Retest report: ACME - Portal');
    expect(file.text).toContain('| SCN.01 | Scenario 1 | No longer possible | VLN.01 | VLN.02 |');
    expect(file.text).toContain('Patch B');
    expect(file.text).not.toContain('Patch A');
  });
});
