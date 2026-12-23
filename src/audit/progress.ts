import type { Check } from '../report/checks';
import type { AuditData } from './useAuditData';

/** A stop on the audit's route: nothing there yet, something left to do, or done. */
export type StopState = 'empty' | 'todo' | 'done';

export interface Stop {
  state: StopState;
  /** Records in it, for the stops that hold a list. */
  count?: number;
  /** Things left to do there. */
  todo: number;
}

export type StopName = 'details' | 'findings' | 'scenarios' | 'recommendations' | 'report';

/** Where the audit stands, for the navigation. It informs and never blocks: every page opens. */
export function auditProgress(
  data: Pick<AuditData, 'findings' | 'scenarios' | 'recommendations'>,
  checks: Pick<Check, 'area'>[],
): Record<StopName, Stop> {
  const todo = (area: StopName) => checks.filter((c) => c.area === area).length;
  const list = (area: StopName, count: number): Stop => {
    const n = todo(area);
    return { count, todo: n, state: n ? 'todo' : count ? 'done' : 'empty' };
  };
  const details = todo('details');
  const reportable = data.findings.some((f) => f.status === 'validated');
  return {
    details: { todo: details, state: details ? 'todo' : 'done' },
    findings: list('findings', data.findings.length),
    scenarios: list('scenarios', data.scenarios.length),
    recommendations: list('recommendations', data.recommendations.length),
    report: {
      todo: checks.length,
      state: !reportable ? 'empty' : checks.length ? 'todo' : 'done',
    },
  };
}
