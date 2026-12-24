import { describe, expect, it } from 'vitest';
import {
  duplicateOf,
  filterFindings,
  type Finding,
  findingProblems,
  findingRef,
  findingSeverity,
  isCvssRated,
  NO_CATEGORY,
  newFinding,
  nextNumberFor,
  type Project,
  severityLabel,
  sortFindings,
  type SortKey,
  sortForReport,
  withNumberTaken,
} from './model';

function finding(number: number, patch: Partial<Finding> = {}): Finding {
  return { ...newFinding(`id-${number}`, 'p1', number, 0), ...patch };
}
// Scores checked against the CVSS module: 9.8 Critical, 9.1 Critical, 6.5 Medium.
const critical = { AV: 'N', AC: 'L', PR: 'N', UI: 'N', S: 'U', C: 'H', I: 'H', A: 'H' } as const;
const critical91 = { ...critical, A: 'N' } as const;
const medium = { ...critical, C: 'L', I: 'L', A: 'N' } as const;

describe('findingRef', () => {
  it('pads to two digits and grows beyond 99', () => {
    expect(findingRef({ number: 1 })).toBe('VLN.01');
    expect(findingRef({ number: 42 })).toBe('VLN.42');
    expect(findingRef({ number: 100 })).toBe('VLN.100');
  });

  it('inserts the category code', () => {
    expect(findingRef({ number: 1, category: 'NET' })).toBe('VLN.NET.01');
    expect(findingRef({ number: 123, category: 'AD' })).toBe('VLN.AD.123');
  });
});

describe('category counters', () => {
  const project: Project = { id: 'p', name: 'P', nextFindingNumber: 5, createdAt: 0 };

  it('counts each category on its own, starting at 1', () => {
    expect(nextNumberFor(project, undefined)).toBe(5);
    expect(nextNumberFor(project, 'NET')).toBe(1);
    const p2 = withNumberTaken(withNumberTaken(project, 'NET', 1), 'NET', 2);
    expect(nextNumberFor(p2, 'NET')).toBe(3);
    expect(nextNumberFor(p2, 'PHY')).toBe(1);
    expect(nextNumberFor(p2, undefined)).toBe(5);
    expect(nextNumberFor(withNumberTaken(p2, undefined, 5), undefined)).toBe(6);
  });

  it('never moves a counter backwards', () => {
    const p = withNumberTaken(project, 'NET', 9);
    expect(nextNumberFor(withNumberTaken(p, 'NET', 3), 'NET')).toBe(10);
    expect(project.categoryCounters).toBeUndefined(); // not mutated
  });
});

describe('severity', () => {
  it('derives severity from the CVSS score', () => {
    expect(findingSeverity(finding(1))).toBe('NotRated');
    expect(findingSeverity(finding(1, { cvssRated: true }))).toBe('None');
    expect(findingSeverity(finding(1, { cvss: { ...critical } }))).toBe('Critical');
    expect(findingSeverity(finding(1, { cvss: { ...medium } }))).toBe('Medium');
  });

  it('uses an override only when it has a justification', () => {
    const f = finding(1, {
      cvss: { ...medium },
      severityOverride: { severity: 'High', justification: '' },
    });
    expect(findingSeverity(f)).toBe('Medium');
    expect(findingProblems({ ...f, title: 'x' })).toEqual([
      'Explain why the severity differs from the CVSS score, or remove the override.',
    ]);
    const justified = {
      ...f,
      severityOverride: { severity: 'High' as const, justification: 'Exposed to the Internet' },
    };
    expect(findingSeverity(justified)).toBe('High');
    expect(findingProblems({ ...justified, title: 'x' })).toEqual([]);
  });

  it('requires a title', () => {
    expect(findingProblems(finding(1, { cvssRated: true }))).toEqual(['Add a title.']);
  });
});

describe('Not rated and Info', () => {
  it('a new vulnerability is not rated until its CVSS is set; 0.0 set on purpose is Info', () => {
    const fresh = finding(1);
    expect(isCvssRated(fresh)).toBe(false);
    expect(findingSeverity(fresh)).toBe('NotRated');
    const info = finding(1, { cvssRated: true });
    expect(isCvssRated(info)).toBe(true);
    expect(findingSeverity(info)).toBe('None');
    expect(severityLabel(findingSeverity(info))).toBe('Info');
    expect(severityLabel('NotRated')).toBe('Not rated');
    expect(severityLabel('High')).toBe('High');
  });

  it('reads vulnerabilities saved before the flag: rated when they score above 0', () => {
    expect(isCvssRated(finding(1, { cvss: { ...medium } }))).toBe(true);
    expect(isCvssRated(finding(1))).toBe(false);
    // Cleared on purpose: not rated, whatever the metrics.
    expect(isCvssRated(finding(1, { cvss: { ...medium }, cvssRated: false }))).toBe(false);
  });

  it('a justified override counts as a rating', () => {
    const f = finding(1, { severityOverride: { severity: 'Low', justification: 'Policy gap' } });
    expect(findingSeverity(f)).toBe('Low');
    expect(findingProblems({ ...f, title: 'x' })).toEqual([]);
  });

  it('cannot be validated while not rated', () => {
    expect(findingProblems(finding(1, { title: 'x' }))).toEqual([
      'Score the vulnerability with CVSS (all impacts None gives 0.0, Info).',
    ]);
    expect(findingProblems(finding(1, { title: 'x', cvssRated: true }))).toEqual([]);
  });

  it('filters on Not rated and sorts it last', () => {
    const list = [finding(1), finding(2, { cvssRated: true }), finding(3, { cvss: { ...medium } })];
    expect(filterFindings(list, { severity: 'NotRated' }).map((f) => f.number)).toEqual([1]);
    expect(filterFindings(list, { severity: 'None' }).map((f) => f.number)).toEqual([2]);
    expect(sortForReport(list).map((f) => f.number)).toEqual([3, 2, 1]);
  });
});

describe('duplicateOf', () => {
  it('copies content with a new id and number, back to draft, without sharing arrays', () => {
    const original = finding(3, { title: 'SQLi', status: 'validated', assets: ['app.example'] });
    const copy = duplicateOf(original, 'new', 7, 99);
    expect(copy).toMatchObject({
      id: 'new',
      number: 7,
      title: 'SQLi (copy)',
      status: 'draft',
      createdAt: 99,
    });
    copy.assets.push('other');
    expect(original.assets).toEqual(['app.example']);
  });
});

describe('filterFindings and sortForReport', () => {
  const list = [
    finding(1, { title: 'Weak TLS', cvss: { ...medium }, assets: ['vpn.acme.local'] }),
    finding(2, { title: 'SQL injection', cvss: { ...critical }, status: 'validated' }),
    finding(3, { title: 'Verbose errors', cvss: { ...critical91 } }),
  ];

  it('filters by severity, status and text (reference, title, assets)', () => {
    expect(filterFindings(list, { severity: 'Medium' }).map((f) => f.number)).toEqual([1]);
    expect(filterFindings(list, { status: 'validated' }).map((f) => f.number)).toEqual([2]);
    expect(filterFindings(list, { text: 'VPN.ACME' }).map((f) => f.number)).toEqual([1]);
    expect(filterFindings(list, { text: 'vln.03' }).map((f) => f.number)).toEqual([3]);
    expect(filterFindings(list, {})).toHaveLength(3);
    const net = finding(1, { category: 'NET' });
    expect(filterFindings([...list, net], { category: 'NET' })).toEqual([net]);
    expect(filterFindings([...list, net], { category: NO_CATEGORY })).toHaveLength(3);
    expect(filterFindings([...list, net], { text: 'vln.net.01' })).toEqual([net]);
  });

  it('sorts by severity, then score (9.8 before 9.1), then number', () => {
    expect(sortForReport(list).map((f) => f.number)).toEqual([2, 3, 1]);
    const same = { cvss: { ...critical } };
    const tied = [
      finding(2, { ...same, category: 'PHY' }),
      finding(1, { ...same, category: 'NET' }),
      finding(7, same),
      finding(1, { ...same, category: 'PHY' }),
    ];
    expect(sortForReport(tied).map(findingRef)).toEqual([
      'VLN.07',
      'VLN.NET.01',
      'VLN.PHY.01',
      'VLN.PHY.02',
    ]);
  });
});

describe('sortFindings', () => {
  const make = (n: number, patch: Partial<Finding>): Finding => ({
    ...newFinding(`f${n}`, 'p', n, 0),
    ...patch,
  });
  const critical = { AV: 'N', AC: 'L', PR: 'N', UI: 'N', S: 'U', C: 'H', I: 'H', A: 'H' } as const;
  const medium = { AV: 'N', AC: 'L', PR: 'L', UI: 'N', S: 'U', C: 'L', I: 'L', A: 'N' } as const;
  const list = [
    make(2, { cvss: medium, cvssRated: true, status: 'validated' }),
    make(10, {}),
    make(1, { cvss: critical, cvssRated: true }),
  ];
  const order = (key: SortKey, reversed = false) =>
    sortFindings(list, { key, reversed }).map((f) => f.number);

  it('sorts each column in its natural order first, then reversed', () => {
    expect(order('ref')).toEqual([1, 2, 10]);
    expect(order('ref', true)).toEqual([10, 2, 1]);
    expect(order('severity')).toEqual([1, 2, 10]);
    expect(order('cvss')).toEqual([1, 2, 10]);
    expect(order('cvss', true)).toEqual([10, 2, 1]);
    expect(order('status')).toEqual([1, 10, 2]);
    expect(order('status', true)).toEqual([2, 1, 10]);
  });
});
