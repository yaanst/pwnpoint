import { type Finding, findingRef, findingSeverity, type Project } from '../findings/model';
import { quadrantOf, type Recommendation, recommendationRef } from '../recommendations/model';
import { type Scenario, scenarioRef } from '../scenarios/model';
import { findingHref, recommendationHref, scenarioHref, VULNERABILITIES_HREF } from '../ui/router';
import { CONTENT_WARNINGS, type ReportDeck, type ReportKind } from './deck';
import { DATE, EMPTY_MISSION, type SecurityLevel, securityStatus, tooSevereFor } from './mission';
import { hasRetest, retestResult, retestView } from './retest';

/** What to look at before sending the report. Pure: records + deck → checks. */

export interface Check {
  /** Stable: the kind of check, and the record's id when it is about one. */
  id: string;
  /** `blocker`: would mislead the client or break the report. `todo`: something is unfinished. */
  level: 'blocker' | 'todo';
  area: 'details' | 'findings' | 'scenarios' | 'recommendations' | 'report';
  text: string;
  /** Where to fix it. */
  href?: string;
  /** Number of records concerned, for a check about several. */
  count?: number;
}

export interface ChecksInput {
  project: Project;
  findings: Finding[];
  scenarios: Scenario[];
  recommendations: Recommendation[];
  /** Number of screenshots per vulnerability id. Without it, evidence is not checked. */
  evidenceCounts?: ReadonlyMap<string, number>;
  /** The report they are for. The retest report has no use for unfinished audit write-ups. */
  kind?: ReportKind;
  /** Adds the warnings of its slides. */
  deck?: Pick<ReportDeck, 'slides'>;
}

const DETAILS_HREF = '#/audit';
const REPORT_HREF = '#/report';
/** Text left to finish. Capitals only, so that ordinary words do not match. */
const LEFTOVER = /\b(?:TODO|TBD|FIXME|XXX+)\b|\b[Ll]orem ipsum\b/;

const leftover = (texts: (string | undefined)[]) =>
  texts.map((t) => LEFTOVER.exec(t ?? '')?.[0]).find(Boolean);
/** "VLN.01, VLN.02 and 3 more". */
const refList = (refs: string[]) =>
  refs.length > 4 ? `${refs.slice(0, 3).join(', ')} and ${refs.length - 3} more` : refs.join(', ');

/** What `tooSevereFor` looks for at this level. */
const severeName = (level: SecurityLevel | null) =>
  level === 'Satisfactory' ? 'Critical or High' : 'Critical';

/** Everything to fix or finish, blockers first, then in the order of the report. */
export function reportChecks(input: ChecksInput): Check[] {
  const { project, findings, scenarios, recommendations } = input;
  const m = { ...EMPTY_MISSION, ...project.mission };
  const byId = new Map(findings.map((f) => [f.id, f]));
  const reported = findings.filter((f) => f.status === 'validated');
  const status = securityStatus(scenarios, m);
  const checks: Check[] = [];
  const add = (
    level: Check['level'],
    area: Check['area'],
    id: string,
    text: string,
    href?: string,
    count?: number,
  ) =>
    checks.push({
      id,
      level,
      area,
      text,
      ...(href ? { href } : {}),
      ...(count === undefined ? {} : { count }),
    });

  // Audit details.
  const detail = (id: string, text: string, level: Check['level'] = 'todo') =>
    add(level, 'details', id, text, DETAILS_HREF);
  if (!m.client.trim()) detail('no-client', 'Add the client’s name.');
  if (!m.product.trim()) detail('no-product', 'Add the product or system assessed.');
  if (!DATE.test(m.from) || !DATE.test(m.to)) detail('no-dates', 'Add the dates of the audit.');
  else if (m.from > m.to) {
    detail('date-order', 'The first day of the audit is after its last day.', 'blocker');
  }
  if (status.level && !m.securityLevelReason.trim()) {
    detail('no-reason', 'Explain the security level in the executive summary.');
  }
  const inDetails = leftover([
    m.client,
    m.product,
    m.scope,
    m.comments,
    m.auditType,
    m.infraType,
    m.leadAuditor,
    ...m.auditors,
    ...m.strengths,
    ...m.weaknesses,
    m.securityLevelReason,
    m.securityLevelNote,
    m.retestSummary,
    m.retestLevelNote,
    m.footerText,
  ]);
  if (inDetails) {
    detail('leftover-details', `The audit details still contain “${inDetails}”.`, 'blocker');
  }

  // Vulnerabilities.
  const drafts = findings.length - reported.length;
  if (drafts) {
    add(
      'todo',
      'findings',
      'drafts',
      drafts === 1
        ? 'One draft vulnerability is left out of the report. Validate it to include it.'
        : `${drafts} draft vulnerabilities are left out of the report. Validate them to include them.`,
      VULNERABILITIES_HREF,
      drafts,
    );
  }
  for (const f of reported) {
    const ref = findingRef(f);
    const about = (level: Check['level'], id: string, text: string) =>
      add(level, 'findings', `${id}:${f.id}`, text, findingHref(f.id));
    if (!f.title.trim()) about('blocker', 'untitled', `${ref} is in the report without a title.`);
    if (findingSeverity(f) === 'NotRated') {
      about('blocker', 'unrated', `${ref} is in the report without a CVSS score.`);
    }
    if (f.severityOverride && !f.severityOverride.justification.trim()) {
      about(
        'blocker',
        'override',
        `The adjusted severity of ${ref} is ignored until you explain it.`,
      );
    }
    const text = leftover([
      f.title,
      f.description,
      f.impact,
      f.evidenceCaption,
      f.retest?.note,
      f.severityOverride?.justification,
      ...f.assets,
      ...f.steps,
      ...f.references,
    ]);
    if (text) about('blocker', 'leftover', `${ref} still contains “${text}”.`);
    if (!f.description.trim()) about('todo', 'no-description', `${ref} has no description.`);
    if (!recommendations.some((r) => r.findingIds.includes(f.id))) {
      about('todo', 'no-recommendation', `${ref} has no recommendation.`);
    }
    if (input.evidenceCounts && !input.evidenceCounts.get(f.id)) {
      about('todo', 'no-evidence', `${ref} has no evidence.`);
    }
  }

  // Retest, once something was retested.
  if (hasRetest(reported)) {
    const missing = reported.filter((f) => !f.retest);
    if (missing.length) {
      add(
        'todo',
        'findings',
        'retest-missing',
        `${refList(missing.map(findingRef))} ${missing.length === 1 ? 'has' : 'have'} no retest result: the retest report says “Not retested”.`,
        VULNERABILITIES_HREF,
        missing.length,
      );
    }
    for (const f of reported) {
      if (!f.retest || f.retest.note.trim()) continue;
      if (f.retest.result === 'not-fixed' || f.retest.result === 'partial') {
        add(
          'todo',
          'findings',
          `retest-note:${f.id}`,
          `${findingRef(f)} is still open after the retest: say what was checked.`,
          findingHref(f.id),
        );
      }
    }
  }

  // Scenarios.
  for (const s of scenarios) {
    const ref = scenarioRef(s);
    const about = (level: Check['level'], id: string, text: string) =>
      add(level, 'scenarios', `${id}:${s.id}`, text, scenarioHref(s.id));
    if (!s.title.trim()) about('blocker', 'untitled', `${ref} is in the report without a title.`);
    if (!s.exploitability || !s.impact) {
      about('todo', 'unrated', `${ref} is not rated, so it does not count in the security level.`);
    }
    if (!s.steps.length) about('todo', 'no-steps', `${ref} has no steps.`);
    if (s.stepsUnordered) {
      about(
        'blocker',
        'unordered',
        `The steps of ${ref} are in the order of the imported file. Put them in attack order.`,
      );
    }
    const cited = s.steps.filter((st) => st.kind === 'finding');
    const gone = cited.filter((st) => !st.findingId || !byId.has(st.findingId)).length;
    if (gone) {
      about(
        'blocker',
        'deleted-steps',
        `${ref} has ${gone === 1 ? 'a step' : `${gone} steps`} pointing to a deleted vulnerability.`,
      );
    }
    const draftRefs = [
      ...new Set(
        cited.flatMap((st) => {
          const f = st.findingId ? byId.get(st.findingId) : undefined;
          return f && f.status !== 'validated' ? [findingRef(f)] : [];
        }),
      ),
    ];
    if (draftRefs.length) {
      about(
        'blocker',
        'draft-steps',
        draftRefs.length === 1
          ? `${ref} cites ${refList(draftRefs)}, a draft without a slide in the report.`
          : `${ref} cites drafts without a slide in the report: ${refList(draftRefs)}.`,
      );
    }
    if (s.steps.length && !s.steps.some((st) => st.chainBreaker)) {
      about('todo', 'no-breaker', `${ref} does not say which step breaks the chain once fixed.`);
    }
    const text = leftover([
      s.title,
      s.start,
      s.goal,
      s.context,
      s.exploitabilityRationale,
      s.impactRationale,
      ...s.steps.flatMap((st) => [
        st.title,
        st.technique,
        st.gains,
        st.chainBreaker ? st.note : '',
      ]),
    ]);
    if (text) about('blocker', 'leftover', `${ref} still contains “${text}”.`);
  }
  if (!status.level) {
    add(
      'todo',
      'scenarios',
      'no-level',
      'The report says that the security level is not rated. Rate a scenario, or choose the level in the audit details.',
      '#/scenarios',
    );
  }

  // Recommendations.
  for (const r of recommendations) {
    const ref = recommendationRef(r);
    const about = (level: Check['level'], id: string, text: string) =>
      add(level, 'recommendations', `${id}:${r.id}`, text, recommendationHref(r.id));
    if (!r.title.trim()) about('blocker', 'untitled', `${ref} is in the report without a title.`);
    if (!quadrantOf(r)) {
      about('todo', 'unrated', `${ref} is not fully rated, so the action plan cannot place it.`);
    }
    const linked = r.findingIds.flatMap((id) => byId.get(id) ?? []);
    if (!linked.length) {
      about('todo', 'unlinked', `${ref} is not linked to any vulnerability.`);
    } else if (linked.every((f) => f.status !== 'validated')) {
      about(
        'todo',
        'only-drafts',
        `${ref} is in the action plan, but only addresses draft vulnerabilities.`,
      );
    }
    const text = leftover([r.title, r.description]);
    if (text) about('blocker', 'leftover', `${ref} still contains “${text}”.`);
  }

  // The report as a whole.
  const retestOnly = input.kind === 'retest';
  if (!retestOnly && !status.note) {
    const severe = tooSevereFor(status.level, reported);
    if (severe.length) {
      add(
        'blocker',
        'report',
        'severe-mismatch',
        `The security level is ${status.level}, but the report has ${severe.length} ${severeName(status.level)} ${severe.length === 1 ? 'vulnerability' : 'vulnerabilities'} (${refList(severe.map(findingRef))}). ${
          status.chosen
            ? 'Choose another level, or explain this one.'
            : `Check the scenarios that use ${severe.length === 1 ? 'it' : 'them'}, or choose the level yourself and say why.`
        }`,
        DETAILS_HREF,
        severe.length,
      );
    }
  }
  if (status.unexplained) {
    add(
      'blocker',
      'details',
      'level-note',
      `The security level you chose is ignored until you explain it: the report says ${status.level}.`,
      DETAILS_HREF,
    );
  }
  if (hasRetest(reported)) {
    // In the audit report these can wait: it does not show the level after the retest.
    const level = retestOnly ? 'blocker' : 'todo';
    const view = retestView({ ...input, mission: m });
    const open = view.findings.filter((f) => retestResult(f) !== 'fixed');
    const severe = view.before && !view.afterStatus.note ? tooSevereFor(view.after, open) : [];
    if (severe.length) {
      add(
        level,
        'report',
        'retest-severe',
        `The security level after the retest is ${view.after}, but ${refList(severe.map(findingRef))} (${severeName(view.after)}) ${severe.length === 1 ? 'is' : 'are'} still open. Check the scenarios, or choose the level yourself and say why.`,
        DETAILS_HREF,
        severe.length,
      );
    }
    if (view.afterStatus.unexplained) {
      add(
        level,
        'details',
        'retest-level-note',
        `The level you chose after the retest is ignored until you explain it: the retest report says ${view.after}.`,
        DETAILS_HREF,
      );
    }
    if (status.chosen && status.fromScenarios && !view.after) {
      add(
        level,
        'details',
        'retest-level',
        'You set the security level yourself, so it cannot be worked out again after the retest: choose that level too.',
        DETAILS_HREF,
      );
    }
  }
  input.deck?.slides.forEach((slide, i) =>
    slide.warnings
      .filter((w) => !CONTENT_WARNINGS.has(w) && !/deleted vulnerability|not rated/.test(w))
      .forEach((w, k) => {
        const { kind, id } = slide.source ?? {};
        const href =
          kind === 'finding' && id
            ? findingHref(id)
            : kind === 'scenario' && id
              ? scenarioHref(id)
              : kind === 'details' || kind === 'summary' || kind === 'cover' || kind === 'retest'
                ? DETAILS_HREF
                : REPORT_HREF;
        add('todo', 'report', `slide:${i + 1}:${k}`, `Slide ${i + 1}: ${w}`, href);
      }),
  );
  const kept =
    input.kind === 'retest'
      ? checks.filter(
          (c) => c.level === 'blocker' || c.id.startsWith('retest-') || c.id.startsWith('slide:'),
        )
      : checks;
  return [...kept.filter((c) => c.level === 'blocker'), ...kept.filter((c) => c.level === 'todo')];
}
