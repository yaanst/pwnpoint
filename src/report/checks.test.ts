import { describe, expect, it } from 'vitest';
import { type Finding, newFinding, type Project } from '../findings/model';
import { newRecommendation, type Recommendation } from '../recommendations/model';
import { findingStep, newScenario, type Scenario } from '../scenarios/model';
import { narrowMeasure } from '../slides/testing';
import { DEFAULT_THEME } from '../slides/theme';
import { type ChecksInput, reportChecks } from './checks';
import { buildReportDeck } from './deck';
import { EMPTY_MISSION, type MissionDetails } from './mission';

const mission: MissionDetails = {
  ...EMPTY_MISSION,
  client: 'ACME',
  product: 'Portal',
  from: '2026-10-12',
  to: '2026-10-16',
  securityLevelReason: 'one scenario is severe',
};
const projectWith = (patch: Partial<MissionDetails> = {}): Project => ({
  id: 'p',
  name: 'ACME',
  nextFindingNumber: 2,
  createdAt: 0,
  mission: { ...mission, ...patch },
});
const f: Finding = {
  ...newFinding('f', 'p', 1, 0),
  title: 'SQL injection',
  description: 'The todo list page is not protected.',
  status: 'validated',
  cvssRated: true,
  cvss: { AV: 'N', AC: 'L', PR: 'N', UI: 'N', S: 'U', C: 'H', I: 'H', A: 'H' },
};
const draft: Finding = { ...newFinding('d', 'p', 2, 0), title: 'Draft' };
const s: Scenario = {
  ...newScenario('s', 'p', 1, 0),
  title: 'Theft',
  exploitability: 5,
  impact: 5,
  steps: [{ ...findingStep('x', 'f'), chainBreaker: true }],
};
const r: Recommendation = {
  ...newRecommendation('r', 'p', 1, 0),
  title: 'Fix',
  complexity: 1,
  workload: 1,
  cost: 1,
  priority: 3,
  findingIds: ['f'],
};
const good: ChecksInput = {
  project: projectWith(),
  findings: [f],
  scenarios: [s],
  recommendations: [r],
  evidenceCounts: new Map([['f', 1]]),
};
const ids = (patch: Partial<ChecksInput>, level?: 'blocker' | 'todo') =>
  reportChecks({ ...good, ...patch })
    .filter((c) => !level || c.level === level)
    .map((c) => c.id);

describe('reportChecks', () => {
  it('has nothing to say about a complete audit', () => {
    const deck = buildReportDeck(good, DEFAULT_THEME, narrowMeasure);
    expect(reportChecks({ ...good, deck })).toEqual([]);
  });

  it('checks the audit details', () => {
    const blank = { client: '', product: ' ', from: '', securityLevelReason: '' };
    expect(ids({ project: projectWith(blank) })).toEqual([
      'no-client',
      'no-product',
      'no-dates',
      'no-reason',
    ]);
    const [order] = reportChecks({ ...good, project: projectWith({ to: '2026-10-01' }) });
    expect(order).toEqual({
      id: 'date-order',
      level: 'blocker',
      area: 'details',
      text: 'The first day of the audit is after its last day.',
      href: '#/audit',
    });
  });

  it('counts the drafts left out', () => {
    const found = reportChecks({ ...good, findings: [f, draft, { ...draft, id: 'e' }] });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ id: 'drafts', level: 'todo', count: 2 });
    expect(found[0]?.text).toBe(
      '2 draft vulnerabilities are left out of the report. Validate them to include them.',
    );
  });

  it('checks each validated vulnerability', () => {
    const bad: Finding = {
      ...f,
      title: '',
      description: '',
      cvssRated: false,
      cvss: { ...f.cvss, C: 'N', I: 'N', A: 'N' },
      severityOverride: { severity: 'Low', justification: ' ' },
    };
    const patch = { findings: [bad], recommendations: [], evidenceCounts: new Map() };
    expect(ids(patch, 'blocker')).toEqual(['untitled:f', 'unrated:f', 'override:f']);
    expect(ids(patch, 'todo')).toEqual([
      'no-description:f',
      'no-recommendation:f',
      'no-evidence:f',
    ]);
    // Without counts, evidence is not checked. Drafts are not checked one by one.
    const { evidenceCounts: _counts, ...uncounted } = { ...good, findings: [bad] };
    expect(reportChecks(uncounted).map((c) => c.id)).not.toContain('no-evidence:f');
    expect(ids({ findings: [f, { ...bad, id: 'z', status: 'draft' }] })).toEqual(['drafts']);
  });

  it('finds text left to finish, but not ordinary words', () => {
    expect(ids({ findings: [{ ...f, impact: 'TODO: ask' }] })).toEqual(['leftover:f']);
    expect(ids({ scenarios: [{ ...s, goal: 'TBD' }] })).toEqual(['leftover:s']);
    expect(ids({ recommendations: [{ ...r, description: 'Lorem ipsum dolor' }] })).toEqual([
      'leftover:r',
    ]);
    expect(ids({ project: projectWith({ scope: 'XXX' }) })).toEqual(['leftover-details']);
    // Private notes never reach the report.
    expect(ids({ findings: [{ ...f, notes: 'TODO' }] })).toEqual([]);
  });

  it('checks the scenarios', () => {
    const bad: Scenario = {
      ...newScenario('b', 'p', 2, 0),
      title: 'B',
      stepsUnordered: true,
      steps: [findingStep('1', 'gone'), findingStep('2', 'd'), findingStep('3', 'd')],
    };
    const patch = { findings: [f, draft], scenarios: [s, bad] };
    expect(ids(patch, 'blocker')).toEqual(['unordered:b', 'deleted-steps:b', 'draft-steps:b']);
    expect(ids(patch, 'todo')).toEqual(['drafts', 'unrated:b', 'no-breaker:b']);
    expect(reportChecks({ ...good, ...patch }).find((c) => c.id === 'draft-steps:b')?.text).toBe(
      'SCN.02 cites VLN.02, a draft without a slide in the report.',
    );
    expect(ids({ scenarios: [{ ...s, steps: [] }] })).toEqual(['no-steps:s']);
    expect(ids({ scenarios: [] })).toEqual(['no-level']);
  });

  it('checks the recommendations', () => {
    const { priority: _p, ...unrated } = r;
    const list = [r, { ...unrated, id: 'u', findingIds: ['d'] }, { ...r, id: 'l', findingIds: [] }];
    expect(ids({ findings: [f, draft], recommendations: list })).toEqual([
      'drafts',
      'unrated:u',
      'only-drafts:u',
      'unlinked:l',
    ]);
  });

  it('blocks a satisfactory level with a critical vulnerability', () => {
    const minor: Scenario = { ...s, exploitability: 1, impact: 1 };
    const [check] = reportChecks({ ...good, scenarios: [minor] });
    expect(check).toMatchObject({ id: 'severe-mismatch', level: 'blocker', count: 1 });
    expect(check?.text).toContain('VLN.01');
  });

  it('blocks Pass with a critical vulnerability, unless the auditor explains it', () => {
    const moderate: Scenario = { ...s, exploitability: 2, impact: 3 };
    const own = (mission: Partial<MissionDetails>) =>
      reportChecks({ ...good, scenarios: [moderate], project: projectWith(mission) }).map(
        (c) => `${c.level} ${c.id}`,
      );
    expect(own({})).toEqual(['blocker severe-mismatch']);
    expect(own({ securityLevelNote: 'Unused without a level' })).toEqual([
      'blocker severe-mismatch',
    ]);
    expect(own({ securityLevel: 'Unsatisfactory' })).toEqual([
      'blocker severe-mismatch',
      'blocker level-note',
    ]);
    expect(own({ securityLevel: 'Unsatisfactory', securityLevelNote: 'Easy to use' })).toEqual([]);
    expect(own({ securityLevel: 'Pass', securityLevelNote: 'Isolated lab' })).toEqual([]);
  });

  it('adds the slides where text does not fit, with their number', () => {
    const project = projectWith({ strengths: Array.from({ length: 40 }, () => 'Strength') });
    const deck = buildReportDeck({ ...good, project }, DEFAULT_THEME, narrowMeasure);
    const [check] = reportChecks({ ...good, project, deck });
    expect(check).toMatchObject({ area: 'report', level: 'todo', href: '#/audit' });
    expect(check?.text).toBe('Slide 5: “Strengths” does not fit. Shorten the list.');
  });
});
