import { describe, expect, it } from 'vitest';
import { type Finding, newFinding } from '../findings/model';
import type { Check } from '../report/checks';
import { auditProgress } from './progress';

const finding = (status: Finding['status']): Finding => ({
  ...newFinding('f1', 'p1', 1, 1),
  status,
});
const data = (findings: Finding[]) => ({ findings, scenarios: [], recommendations: [] });
const check = (area: Check['area']) => ({ area });

describe('auditProgress', () => {
  it('shows an empty audit as nothing yet, not as work to do', () => {
    const p = auditProgress(data([]), []);
    expect(p.findings).toEqual({ state: 'empty', count: 0, todo: 0 });
    expect(p.scenarios.state).toBe('empty');
    expect(p.report.state).toBe('empty');
  });

  it('counts what is left per stop, and all of it on the report', () => {
    const p = auditProgress(data([finding('validated')]), [
      check('details'),
      check('findings'),
      check('findings'),
    ]);
    expect(p.details).toEqual({ state: 'todo', todo: 1 });
    expect(p.findings).toEqual({ state: 'todo', count: 1, todo: 2 });
    expect(p.report).toEqual({ state: 'todo', todo: 3 });
  });

  it('is done when nothing is left', () => {
    const p = auditProgress(data([finding('validated')]), []);
    expect(p.findings.state).toBe('done');
    expect(p.report.state).toBe('done');
  });
});
