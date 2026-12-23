import type { BaseMetrics, Severity } from '../cvss/cvss31';
import { type CvssResult, cvssResult, type EnvMetrics } from '../cvss/environmental';
import type { MissionDetails } from '../report/mission';
import type { Category } from './categories';
import { compareRefs } from './refs';

export const SEVERITIES: readonly Severity[] = ['Critical', 'High', 'Medium', 'Low', 'None'];

/** A finding's severity as shown: a CVSS rating, or not rated while the CVSS is unset. */
export type SeverityView = Severity | 'NotRated';
export const SEVERITY_VIEWS: readonly SeverityView[] = [...SEVERITIES, 'NotRated'];

/** On screen: a score of 0.0 is "Info"; a finding whose CVSS was never set is "Not rated". */
export function severityLabel(s: SeverityView): string {
  if (s === 'None') return 'Info';
  if (s === 'NotRated') return 'Not rated';
  return s;
}
export type FindingStatus = 'draft' | 'validated';
export const STATUSES: readonly FindingStatus[] = ['draft', 'validated'];

export interface Project {
  id: string;
  name: string;
  /**
   * Next number for findings without a category. Numbers are never reused, even after a delete.
   */
  nextFindingNumber: number;
  /** Next number per category code (NET → 3). A missing code starts at 1. */
  categoryCounters?: Record<string, number>;
  /** This project's own categories, after the built-in ones. */
  categories?: Category[];
  /** Next number for recommendations without a category (REC.01). Missing: 1. */
  nextRecommendationNumber?: number;
  /** Next number per recommendation category code (ACC → 3). */
  recommendationCounters?: Record<string, number>;
  /** This project's own recommendation categories, after the built-in ones. */
  recommendationCategories?: Category[];
  /** Report details and executive summary. Missing until the auditor fills them in. */
  mission?: MissionDetails;
  /** Next scenario number (SCN.NN). Missing on projects created before scenarios: starts at 1. */
  nextScenarioNumber?: number;
  /** Deleted records (id → when), so that merging a colleague's file does not bring them back. */
  deleted?: Record<string, number>;
  createdAt: number;
}

export interface SeverityOverride {
  severity: Severity;
  /** Mandatory: why the severity differs from the CVSS score. */
  justification: string;
}

export const RETEST_RESULTS = ['fixed', 'partial', 'not-fixed', 'not-tested'] as const;
export type RetestResult = (typeof RETEST_RESULTS)[number];
export const RETEST_LABELS: Record<RetestResult, string> = {
  fixed: 'Fixed',
  partial: 'Partially fixed',
  'not-fixed': 'Not fixed',
  'not-tested': 'Not retested',
};

export interface Retest {
  result: RetestResult;
  /** Day of the retest, YYYY-MM-DD, or empty. */
  date: string;
  /** What was checked. Shown in the report. */
  note: string;
}

export interface Finding {
  id: string;
  projectId: string;
  /** Stable number within its category (or within findings without one): VLN.01, VLN.NET.01… */
  number: number;
  /** Reference kept from an imported file (e.g. VLN.05a): shown instead of the built one. */
  ref?: string;
  /** Category code (NET, PHY…), shown in the reference. None: VLN.NN. */
  category?: string;
  title: string;
  /** Affected assets (hosts, URLs, applications), one per entry. */
  assets: string[];
  /** Markdown-lite text. */
  description: string;
  impact: string;
  /** Ordered steps to reproduce, Markdown-lite each. */
  steps: string[];
  /** URLs or citations, stored as text and never fetched. */
  references: string[];
  /** One caption for the evidence images as a whole, shown under them on the slides. */
  evidenceCaption?: string;
  status: FindingStatus;
  cvss: BaseMetrics;
  /** Environmental metrics for this client's context. When any is set, its score is used. */
  cvssEnv?: EnvMetrics;
  /**
   * Whether the auditor set the CVSS (a metric chosen or a vector applied). Unset on findings
   * saved before this field existed: those count as set when they score above 0.
   */
  cvssRated?: boolean;
  severityOverride?: SeverityOverride;
  /** Outcome of the retest, once the client fixed things. Never changes the severity. */
  retest?: Retest;
  /** Private notes of the auditor: kept in audit files, never shown on slides or in exports. */
  notes?: string;
  createdAt: number;
  updatedAt: number;
}

export const DEFAULT_CVSS: BaseMetrics = {
  AV: 'N',
  AC: 'L',
  PR: 'N',
  UI: 'N',
  S: 'U',
  C: 'N',
  I: 'N',
  A: 'N',
};

/** "VLN.01" … "VLN.99", then "VLN.100" (two digits minimum); "VLN.NET.01" with a category. */
export function findingRef(f: Pick<Finding, 'number' | 'category' | 'ref'>): string {
  if (f.ref) return f.ref;
  const n = String(f.number).padStart(2, '0');
  return f.category ? `VLN.${f.category}.${n}` : `VLN.${n}`;
}

/** The project's next number for a category (undefined: no category). */
export function nextNumberFor(project: Project, category: string | undefined): number {
  return category ? (project.categoryCounters?.[category] ?? 1) : project.nextFindingNumber;
}

/** The project with that category's counter moved past `number`. */
export function withNumberTaken(
  project: Project,
  category: string | undefined,
  number: number,
): Project {
  if (!category) {
    return { ...project, nextFindingNumber: Math.max(project.nextFindingNumber, number + 1) };
  }
  const counters = { ...project.categoryCounters };
  counters[category] = Math.max(counters[category] ?? 1, number + 1);
  return { ...project, categoryCounters: counters };
}

export function newFinding(
  id: string,
  projectId: string,
  number: number,
  now: number,
  category?: string,
): Finding {
  return {
    id,
    projectId,
    number,
    ...(category ? { category } : {}),
    title: '',
    assets: [],
    description: '',
    impact: '',
    steps: [],
    references: [],
    status: 'draft',
    cvss: { ...DEFAULT_CVSS },
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * The finding's CVSS score: the base score, or the environmental score when any environmental
 * metric is set.
 */
export function findingCvss(finding: Pick<Finding, 'cvss' | 'cvssEnv'>): CvssResult {
  return cvssResult(finding.cvss, finding.cvssEnv);
}

export function cvssSeverity(finding: Pick<Finding, 'cvss' | 'cvssEnv'>): Severity {
  return findingCvss(finding).severity;
}

/** The severity shown on slides: the override when there is a valid one, else the CVSS rating. */
export function effectiveSeverity(
  finding: Pick<Finding, 'cvss' | 'cvssEnv' | 'severityOverride'>,
): Severity {
  const o = finding.severityOverride;
  return o && o.justification.trim() ? o.severity : cvssSeverity(finding);
}

/** Whether the finding has a CVSS score the auditor set (0.0 included). */
export function isCvssRated(f: Pick<Finding, 'cvss' | 'cvssEnv' | 'cvssRated'>): boolean {
  return f.cvssRated ?? findingCvss(f).score > 0;
}

/** The severity shown in the app and on slides: "NotRated" until the CVSS is set or overridden. */
export function findingSeverity(
  f: Pick<Finding, 'cvss' | 'cvssEnv' | 'cvssRated' | 'severityOverride'>,
): SeverityView {
  const o = f.severityOverride;
  if (o && o.justification.trim()) return o.severity;
  return isCvssRated(f) ? cvssSeverity(f) : 'NotRated';
}

/** Problems that block marking a finding as validated, phrased for the user. */
export function findingProblems(f: Finding): string[] {
  const problems: string[] = [];
  if (!f.title.trim()) problems.push('Add a title.');
  if (findingSeverity(f) === 'NotRated') {
    problems.push('Score the vulnerability with CVSS (all impacts None gives 0.0, Info).');
  }
  if (f.severityOverride && !f.severityOverride.justification.trim()) {
    problems.push('Explain why the severity differs from the CVSS score, or remove the override.');
  }
  return problems;
}

/** Copy of a finding with a new id and number (same category), back to draft. */
export function duplicateOf(f: Finding, id: string, number: number, now: number): Finding {
  // A copy gets its own number: a reference kept from an imported file belongs to the original,
  // and so does its retest.
  const { ref: _ref, retest: _retest, ...rest } = structuredClone(f);
  return {
    ...rest,
    id,
    number,
    title: f.title ? `${f.title} (copy)` : '',
    status: 'draft',
    createdAt: now,
    updatedAt: now,
  };
}

/** Filter value for findings without a category. */
export const NO_CATEGORY = '-';

export interface FindingFilter {
  severity?: SeverityView;
  /** A category code, or NO_CATEGORY. */
  category?: string;
  status?: FindingStatus;
  /** Case-insensitive match on reference, title and assets. */
  text?: string;
}

export function filterFindings(findings: Finding[], filter: FindingFilter): Finding[] {
  const text = filter.text?.trim().toLowerCase();
  return findings.filter(
    (f) =>
      (!filter.severity || findingSeverity(f) === filter.severity) &&
      (!filter.status || f.status === filter.status) &&
      (!filter.category || (f.category ?? NO_CATEGORY) === filter.category) &&
      (!text || [findingRef(f), f.title, ...f.assets].some((s) => s.toLowerCase().includes(text))),
  );
}

/**
 * Findings ordered for a report: by severity (Critical first), then CVSS score, then category
 * (none first), then number.
 */
export type SortKey = 'ref' | 'severity' | 'cvss' | 'status';
export interface ListSort {
  key: SortKey;
  /** `true`: the column's natural order is reversed. */
  reversed: boolean;
}

/**
 * The list sorted by one column, ties in report order. Each column's natural order puts what
 * matters first: references ascending, most severe first, highest CVSS first (not rated last),
 * drafts first (what is left to do).
 */
export function sortFindings(findings: Finding[], sort: ListSort): Finding[] {
  const base = sortForReport(findings);
  const position = new Map(base.map((f, i) => [f.id, i]));
  const score = (f: Finding) => (isCvssRated(f) ? findingCvss(f).score : -1);
  const by: Record<SortKey, (a: Finding, b: Finding) => number> = {
    ref: (a, b) => compareRefs(findingRef(a), findingRef(b)),
    severity: (a, b) =>
      SEVERITY_VIEWS.indexOf(findingSeverity(a)) - SEVERITY_VIEWS.indexOf(findingSeverity(b)),
    cvss: (a, b) => score(b) - score(a),
    status: (a, b) => (a.status === b.status ? 0 : a.status === 'draft' ? -1 : 1),
  };
  const sign = sort.reversed ? -1 : 1;
  return [...base].sort(
    (a, b) => sign * by[sort.key](a, b) || (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0),
  );
}

export function sortForReport(findings: Finding[]): Finding[] {
  const rank = (f: Finding) => SEVERITY_VIEWS.indexOf(findingSeverity(f));
  const cat = (f: Finding) => f.category ?? '';
  return [...findings].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      findingCvss(b).score - findingCvss(a).score ||
      (cat(a) < cat(b) ? -1 : cat(a) > cat(b) ? 1 : 0) ||
      a.number - b.number ||
      compareRefs(findingRef(a), findingRef(b)),
  );
}
