import { type Finding, type RetestResult, sortForReport } from '../findings/model';
import type { Recommendation } from '../recommendations/model';
import { avoidable, successors } from '../scenarios/graph';
import type { Scenario } from '../scenarios/model';
import { type SecurityLevel, securityStatus } from './mission';

/**
 * What the retest changed: the results of the reported vulnerabilities, the attack scenarios that
 * no longer work, the security level that follows and the actions left. Pure module.
 */

/** Worst first: what is still open comes before what is fixed. */
export const RETEST_ORDER: readonly RetestResult[] = [
  'not-fixed',
  'partial',
  'not-tested',
  'fixed',
];

/** The result of a reported vulnerability: without one, it was not retested. */
export const retestResult = (f: Finding): RetestResult => f.retest?.result ?? 'not-tested';

/** Whether something was really retested: there is a retest report from then on. */
export const hasRetest = (findings: Finding[]): boolean =>
  findings.some((f) => f.status === 'validated' && f.retest && f.retest.result !== 'not-tested');

/**
 * - `broken`: every path to the goal goes through a fixed vulnerability.
 * - `reduced`: a step is fixed, but another path still reaches the goal.
 * - `possible`: no step is fixed.
 */
export type ScenarioState = 'broken' | 'reduced' | 'possible';

export interface ScenarioAfter {
  scenario: Scenario;
  state: ScenarioState;
  /** Its fixed vulnerabilities, in step order. */
  fixed: Finding[];
  /** Its other vulnerabilities, in step order: a partial fix still counts as open. */
  open: Finding[];
}

export function scenarioAfter(scenario: Scenario, findings: Map<string, Finding>): ScenarioAfter {
  const of = scenario.steps.map((s) =>
    s.kind === 'finding' && s.findingId ? findings.get(s.findingId) : undefined,
  );
  const isFixed = (f: Finding | undefined) => !!f && f.retest?.result === 'fixed';
  const blocked = new Set(of.flatMap((f, i) => (isFixed(f) ? [i] : [])));
  const used = [...new Set(of.filter((f): f is Finding => !!f))];
  const state: ScenarioState = !blocked.size
    ? 'possible'
    : avoidable(successors(scenario.steps), blocked)
      ? 'reduced'
      : 'broken';
  return {
    scenario,
    state,
    fixed: used.filter(isFixed),
    open: used.filter((f) => !isFixed(f)),
  };
}

export interface RetestView {
  /** Every reported vulnerability, what is still open first. */
  findings: Finding[];
  counts: Record<RetestResult, number>;
  scenarios: ScenarioAfter[];
  /**
   * The security level of the audit, and the one left by the scenarios still possible. Both null
   * when the auditor chose the level: without rated scenarios it cannot be worked out again.
   */
  before: SecurityLevel | null;
  after: SecurityLevel | null;
  /** Actions that address a vulnerability still open. */
  actions: Recommendation[];
  /** First and last day of the retest (YYYY-MM-DD), or empty. */
  from: string;
  to: string;
}

export function retestView(input: {
  findings: Finding[];
  scenarios: Scenario[];
  recommendations: Recommendation[];
}): RetestView {
  const reported = sortForReport(input.findings.filter((f) => f.status === 'validated'));
  const byId = new Map(input.findings.map((f) => [f.id, f]));
  const counts = { fixed: 0, partial: 0, 'not-fixed': 0, 'not-tested': 0 };
  for (const f of reported) counts[retestResult(f)]++;
  const scenarios = [...input.scenarios]
    .sort((a, b) => a.number - b.number)
    .map((s) => scenarioAfter(s, byId));
  const before = securityStatus(input.scenarios).level;
  const left = scenarios.filter((s) => s.state !== 'broken').map((s) => s.scenario);
  const rated = securityStatus(left).level;
  const dates = reported.flatMap((f) =>
    f.retest?.date && f.retest.result !== 'not-tested' ? [f.retest.date] : [],
  );
  dates.sort();
  const open = new Set(reported.filter((f) => retestResult(f) !== 'fixed').map((f) => f.id));
  return {
    findings: RETEST_ORDER.flatMap((r) => reported.filter((f) => retestResult(f) === r)),
    counts,
    scenarios,
    before,
    // An unrated scenario that still works leaves the level open.
    after: before && (rated ?? (left.length ? null : 'Satisfactory')),
    actions: input.recommendations.filter((r) => r.findingIds.some((id) => open.has(id))),
    from: dates[0] ?? '',
    to: dates[dates.length - 1] ?? '',
  };
}
