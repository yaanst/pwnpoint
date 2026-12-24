import { type Finding, findingSeverity, sortForReport } from '../findings/model';
import type { Scenario } from '../scenarios/model';
import { type ScenarioSeverity, scenarioSeverity } from '../scenarios/rating';

/**
 * Mission details (the report's "assessment modalities") and executive summary of a project.
 * Pure module.
 */
export interface MissionDetails {
  client: string;
  product: string;
  /** First and last day of the assessment, YYYY-MM-DD, or empty. */
  from: string;
  to: string;
  /** Report version, e.g. "1.0". */
  version: string;
  leadAuditor: string;
  /** One per entry. */
  auditors: string[];
  /** e.g. Internal penetration test, Web application assessment. */
  auditType: string;
  scope: string;
  /** e.g. On-premises, Cloud, Hybrid. */
  infraType: string;
  /** Markdown-lite. */
  comments: string;
  /** Executive summary: what the client does well, one per entry. */
  strengths: string[];
  /** Executive summary: areas of improvement, one per entry. */
  weaknesses: string[];
  /** Completes "<product>'s security level is <level>, as <reason>." */
  securityLevelReason: string;
  /**
   * Level chosen by the auditor, and why. Once a scenario is rated it replaces the level that the
   * scenarios give, but only with an explanation, which is printed in the report.
   */
  securityLevel?: SecurityLevel;
  securityLevelNote?: string;
  /** The same for the level after the retest. */
  retestLevel?: SecurityLevel;
  retestLevelNote?: string;
  /** Conclusion of the retest, on the first slide of the retest report. Markdown-lite. */
  retestSummary?: string;
  /** Language of this audit's report. Missing: the report template's. */
  language?: 'en' | 'fr';
  /** Footer text of this audit's report. Missing: the report template's. */
  footerText?: string;
  /** Repeat the agenda before each section. Missing: yes. */
  sectionAgendas?: boolean;
  /** Add the appendix (rating scales). Missing: yes. */
  appendix?: boolean;
}

export const EMPTY_MISSION: MissionDetails = {
  client: '',
  product: '',
  from: '',
  to: '',
  version: '1.0',
  leadAuditor: '',
  auditors: [],
  auditType: '',
  scope: '',
  infraType: '',
  comments: '',
  strengths: [],
  weaknesses: [],
  securityLevelReason: '',
};

export const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export type SecurityLevel = 'Satisfactory' | 'Pass' | 'Improvements required' | 'Unsatisfactory';
export const SECURITY_LEVELS: readonly SecurityLevel[] = [
  'Satisfactory',
  'Pass',
  'Improvements required',
  'Unsatisfactory',
];
/** Global security status scale (appendix). */
export const SECURITY_LEVEL_RULES: Record<SecurityLevel, string> = {
  Satisfactory: 'No or only minor attack scenarios identified',
  Pass: 'At least 1 moderate attack scenario identified',
  'Improvements required': 'At least 1 major attack scenario identified',
  Unsatisfactory: 'At least 1 severe attack scenario identified',
};
const BY_WORST: Record<ScenarioSeverity, SecurityLevel> = {
  Minor: 'Satisfactory',
  Moderate: 'Pass',
  Major: 'Improvements required',
  Severe: 'Unsatisfactory',
};

export interface SecurityStatus {
  /** null until a scenario is rated or a level chosen: the report never claims one nobody gave. */
  level: SecurityLevel | null;
  /** The level is the auditor's choice, not the one of the attack scenarios. */
  chosen: boolean;
  /** The level that the attack scenarios alone give: null when none is rated. */
  fromScenarios: SecurityLevel | null;
  /** Why the auditor chose the level, or empty. */
  note: string;
  /** The auditor chose a level against the scenarios without saying why: it is not used. */
  unexplained: boolean;
  /** The scenarios with the worst severity, which set the level. */
  worst: Scenario[];
  /** Scenarios without a rating: they do not count until they are rated. */
  unrated: Scenario[];
}

/**
 * The level the auditor chose, or the one worked out from the scenarios. Going against the
 * scenarios takes an explanation, like an adjusted severity: without one the choice is ignored.
 */
export function settleLevel(
  fromScenarios: SecurityLevel | null,
  choice?: SecurityLevel,
  why = '',
): Pick<SecurityStatus, 'level' | 'chosen' | 'fromScenarios' | 'note' | 'unexplained'> {
  const note = why.trim();
  const chosen = !!choice && (!fromScenarios || !!note);
  return {
    level: chosen ? choice : fromScenarios,
    chosen,
    fromScenarios,
    note: chosen ? note : '',
    unexplained: !!choice && !chosen,
  };
}

/**
 * The vulnerabilities too severe for a level, most severe first. The level comes from the attack
 * scenarios: a severe vulnerability that is in none of them would go unnoticed.
 */
export function tooSevereFor(level: SecurityLevel | null, findings: Finding[]): Finding[] {
  const severe = level === 'Satisfactory' ? ['Critical', 'High'] : ['Critical'];
  if (level !== 'Satisfactory' && level !== 'Pass') return [];
  return sortForReport(findings.filter((f) => severe.includes(findingSeverity(f))));
}

/**
 * The global security status: set by the worst rated attack scenario, or by the auditor in the
 * audit details.
 */
export function securityStatus(
  scenarios: Scenario[],
  mission?: Pick<MissionDetails, 'securityLevel' | 'securityLevelNote'>,
): SecurityStatus {
  const rated = scenarios.flatMap((s) =>
    s.exploitability && s.impact
      ? [{ s, severity: scenarioSeverity(s.exploitability, s.impact) }]
      : [],
  );
  const order: ScenarioSeverity[] = ['Minor', 'Moderate', 'Major', 'Severe'];
  const worst = rated.reduce<ScenarioSeverity>(
    (w, r) => (order.indexOf(r.severity) > order.indexOf(w) ? r.severity : w),
    'Minor',
  );
  return {
    ...settleLevel(
      rated.length ? BY_WORST[worst] : null,
      mission?.securityLevel,
      mission?.securityLevelNote,
    ),
    worst: rated.filter((r) => r.severity === worst).map((r) => r.s),
    unrated: scenarios.filter((s) => !s.exploitability || !s.impact),
  };
}

/** "<product>'s security level is <level>, as <reason>." */
export function securitySentence(m: MissionDetails, level: SecurityLevel | null): string {
  const product = m.product.trim() || 'The assessed scope';
  if (!level)
    return 'The security level is not rated yet: rate an attack scenario, or choose a level.';
  const reason = m.securityLevelReason.trim().replace(/\.$/, '');
  const owner = product.endsWith('s') ? `${product}’` : `${product}’s`;
  return `${owner} security level is ${level}${reason ? `, as ${reason}` : ''}.`;
}

const MONTHS = {
  en: [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ],
  fr: [
    'janvier',
    'février',
    'mars',
    'avril',
    'mai',
    'juin',
    'juillet',
    'août',
    'septembre',
    'octobre',
    'novembre',
    'décembre',
  ],
} as const;

/** "16 October 2026", "12–16 October 2026", "28 September – 2 October 2026"; empty if unset. */
export function formatDateRange(from: string, to: string, language: 'en' | 'fr' = 'en'): string {
  const parse = (d: string) => {
    if (!DATE.test(d)) return null;
    const [y, m, day] = d.split('-').map(Number) as [number, number, number];
    return { y, m, day };
  };
  const a = parse(from);
  const b = parse(to) ?? a;
  const start = a ?? b;
  if (!start || !b) return '';
  const month = (m: number) => MONTHS[language][m - 1] ?? '';
  const one = (d: { y: number; m: number; day: number }) => `${d.day} ${month(d.m)} ${d.y}`;
  if (start.y === b.y && start.m === b.m && start.day === b.day) return one(b);
  if (start.y === b.y && start.m === b.m) return `${start.day}–${b.day} ${month(b.m)} ${b.y}`;
  if (start.y === b.y) return `${start.day} ${month(start.m)} – ${one(b)}`;
  return `${one(start)} – ${one(b)}`;
}
