import { describe, expect, it } from 'vitest';
import { findingRef } from '../findings/model';
import { buildPlan, categoryCodes, isoDate } from './build';
import { suggestColumns, suggestMapping } from './mapping';
import { buildXlsx, templateSheets } from './testing';
import { readXlsx } from './xlsx';

const workbook = async () => readXlsx(await buildXlsx(templateSheets()));

describe('suggestMapping', () => {
  it('recognises each sheet of the template and its header row', async () => {
    const m = suggestMapping(await workbook());
    expect(m.keepRefs).toBe(true);
    expect(m.sheets.map((s) => [s.sheet, s.role, s.headerRow])).toEqual([
      ['Summary', 'summary', 0],
      ['Vulnerabilities', 'findings', 2],
      ['Recommendations', 'recommendations', 1],
      ['Scenarios', 'scenarios', 1],
      ['Mapping', 'links', 1],
      ['Scales', 'ignore', 0],
      ['Categories', 'ignore', 0],
    ]);
  });

  it('suggests the columns, numeric scores and reference kinds included', async () => {
    const m = suggestMapping(await workbook());
    const cols = (name: string) =>
      Object.fromEntries(
        (m.sheets.find((s) => s.sheet === name)?.columns ?? [])
          .map((f, c) => [f, c] as const)
          .filter(([f]) => f),
      );
    expect(cols('Vulnerabilities')).toEqual({
      category: 1,
      title: 3,
      ref: 4,
      severity: 5,
      AV: 10,
      AC: 11,
      PR: 12,
      UI: 13,
      C: 14,
      I: 15,
      A: 16,
      S: 17,
    });
    expect(cols('Scenarios')).toEqual({
      title: 1,
      context: 2,
      ref: 3,
      exploitability: 5,
      exploitabilityRationale: 6,
      impact: 8,
      impactRationale: 9,
    });
    expect(cols('Recommendations')).toMatchObject({ title: 1, ref: 3, category: 4, priority: 8 });
    expect(cols('Mapping')).toEqual({ finding: 1, scenario: 6, recommendation: 13 });
  });
});

describe('suggestColumns for vulnerabilities', () => {
  const sheet = (headers: string[]) => ({
    name: 'V',
    hidden: false,
    rows: [headers.map((t) => ({ kind: 'text' as const, text: t }))],
  });
  it('uses a lone Description column as the title, and keeps both when there is a title', () => {
    expect(suggestColumns(sheet(['Reference', 'Description']), 'findings', 0)).toEqual([
      'ref',
      'title',
    ]);
    expect(suggestColumns(sheet(['Title', 'Description']), 'findings', 0)).toEqual([
      'title',
      'description',
    ]);
  });
});

describe('buildPlan', () => {
  it('builds vulnerabilities with the file references, categories and CVSS metrics', async () => {
    const wb = await workbook();
    const plan = buildPlan(wb, suggestMapping(wb));
    expect(plan.findings.map((f) => [f.ref, f.number, f.category, f.title])).toEqual([
      ['VLN.01', 1, 'GOV', 'No documented patch process.'],
      ['VLN.02', 2, 'NS', 'Database reachable from the user VLAN.'],
      ['VLN.05a', 5, 'IAM', 'Anonymous LDAP bind.'],
      ['VLN.05b', 5, 'IAM', 'Admin console without MFA.'],
    ]);
    expect(plan.findings[1]?.cvss).toEqual({
      AV: 'N',
      AC: 'L',
      PR: 'L',
      UI: 'N',
      S: 'C',
      C: 'H',
      I: 'L',
      A: 'N',
    });
    // Without a title column, the Description column is the title; the description stays empty.
    expect(plan.findings[1]?.description).toBe('');
    expect(plan.findingCategories).toEqual([
      { code: 'GOV', name: 'Governance' },
      { code: 'NS', name: 'Network Security' },
      { code: 'IAM', name: 'Identity & Access Management' },
    ]);
  });

  it('rates scenarios and recommendations, and links them through the mapping sheet', async () => {
    const wb = await workbook();
    const plan = buildPlan(wb, suggestMapping(wb));
    expect(plan.scenarios.map((s) => [s.ref, s.exploitability, s.impact, s.findingKeys])).toEqual([
      ['SCN.01', 3, 4, ['vln.02', 'vln.05a', 'vln.05b']],
      ['SCN.02', 4, 1, []],
    ]);
    expect(plan.scenarios[0]?.context).toBe('Prerequisites: access to the user VLAN.');
    expect(
      plan.recommendations.map((r) => [r.ref, r.category, r.cost, r.priority, r.findingKeys]),
    ).toEqual([
      ['REC01', 'NS', 2, 3, ['vln.02']],
      ['REC02', 'IAM', 1, undefined, ['vln.05a', 'vln.05b']],
      ['REC03', 'GOV', 1, 3, []],
    ]);
    expect(plan.links).toBe(6);
    expect(plan.unorderedScenarios).toBe(1);
  });

  it('reads the report details from the summary sheet', async () => {
    const wb = await workbook();
    expect(buildPlan(wb, suggestMapping(wb)).mission).toEqual({
      from: '2026-12-01',
      to: '2026-12-12',
      leadAuditor: 'Alice Martin',
      auditors: ['Bob Lee', 'Chloé Dubois'],
      client: 'Example Corp',
      auditType: 'Internal penetration test',
      scope: 'Head office network',
      infraType: 'On-premises',
      comments: 'Tests run from the guest VLAN.',
    });
  });

  it('lists what the user should check', async () => {
    const wb = await workbook();
    expect(buildPlan(wb, suggestMapping(wb)).problems).toEqual([
      'Vulnerability VLN.05a: the file says Low, the CVSS vector gives Medium.',
      'Vulnerability VLN.05b: CVSS S missing or invalid. Set it in PwnPoint.',
      'Recommendation REC02: priority "Urgent" is not 1, 2 or 3; it is not rated.',
      'Mapping, row 3: the vulnerability reference is #N/A (an Excel error), so this link is skipped.',
      'Mapping, row 7: vulnerability VLN.09 is not in the file, so this link is skipped.',
      'Mapping: 1 row has an Excel error instead of a scenario reference (row 8); they get no scenario link.',
    ]);
  });

  it('without the file references, numbers everything and imports no categories', async () => {
    const wb = await workbook();
    const plan = buildPlan(wb, { ...suggestMapping(wb), keepRefs: false });
    expect(plan.findings.map((f) => findingRef(f))).toEqual([
      'VLN.01',
      'VLN.02',
      'VLN.03',
      'VLN.04',
    ]);
    expect(plan.findings.every((f) => !f.category)).toBe(true);
    expect(plan.findingCategories).toEqual([]);
    expect(plan.recommendations.map((r) => r.number)).toEqual([1, 2, 3]);
    expect(plan.scenarios[0]?.findingKeys).toEqual(['vln.02', 'vln.05a', 'vln.05b']);
  });
});

describe('helpers', () => {
  it('makes unique category codes from names', () => {
    const codes = categoryCodes(
      [
        'Identity & Access Management',
        'Security in Development',
        'Training',
        'Internal Audit Mgmt',
      ],
      ['NET'],
    );
    expect([...codes.values()]).toEqual(['IAM', 'SD', 'TRA', 'IAM2']);
  });

  it('reads dates written in several ways', () => {
    expect(isoDate({ kind: 'text', text: '02/03/2026' })).toBe('2026-03-02');
    expect(isoDate({ kind: 'text', text: '2026-03-02T10:00' })).toBe('2026-03-02');
    expect(isoDate({ kind: 'date', text: '2026-03-02 10:00' })).toBe('2026-03-02');
    expect(isoDate({ kind: 'text', text: 'DATE_FROM' })).toBe('');
    expect(isoDate({ kind: 'text', text: '31/13/2026' })).toBe('');
  });
});
