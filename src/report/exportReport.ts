import { langTag, PPTX_TYPE, safeFileName } from '../export/collect';
import { cell, findingMarkdown, scenarioMarkdown } from '../export/markdown';
import { buildPptx } from '../export/pptx';
import { type Finding, findingRef, findingSeverity, type Project } from '../findings/model';
import {
  quadrantOf,
  type Recommendation,
  recommendationRef,
  sortForPlan,
} from '../recommendations/model';
import type { Slide } from '../slides/layout';
import { scenarioRef } from '../scenarios/model';
import { LABELS, severityText, type SlideTheme } from '../slides/theme';
import type { ReportKind } from './deck';
import { levelNote, REPORT_LABELS, reportRecommendationRows } from './labels';
import { EMPTY_MISSION, formatDateRange, securityStatus } from './mission';
import { retestResult, retestView } from './retest';
import { reportFindings } from './sections';
import type { ReportData } from './useReportDeck';

/** Files made from the report deck: PowerPoint and Markdown. */

/** Slides of the deck as a PowerPoint file (the whole report, or one record's slides). */
export function slidesPptx(
  slides: Slide[],
  { theme, bytes }: Pick<ReportData, 'theme' | 'bytes'>,
  title: string,
): Blob {
  const file = buildPptx(slides, bytes, {
    title,
    lang: langTag(theme),
    headingFont: theme.headingFont,
    bodyFont: theme.bodyFont,
    created: new Date(),
  });
  return new Blob([file], { type: PPTX_TYPE });
}

const baseName = (project: Project, kind: ReportKind = 'audit') =>
  `${safeFileName(project.name, 'audit')}-${kind === 'retest' ? 'retest-' : ''}report`;

/** The whole report as a PowerPoint file. `report` must come from the hook without `edited`. */
export function reportPptx(
  report: Pick<ReportData, 'deck' | 'theme' | 'bytes'>,
  project: Project,
  kind: ReportKind = 'audit',
): { blob: Blob; fileName: string; slides: number } {
  const m = project.mission;
  const title = [m?.client, m?.product]
    .map((t) => t?.trim())
    .filter(Boolean)
    .join(' ');
  return {
    blob: slidesPptx(report.deck.slides, report, title || project.name),
    fileName: `${baseName(project, kind)}.pptx`,
    slides: report.deck.slides.length,
  };
}

/** One vulnerability as Markdown, with its recommendations and screenshot captions. */
export function reportFindingMarkdown(
  f: Finding,
  report: Pick<ReportData, 'theme' | 'recommendations' | 'evidence'>,
  project: Project | undefined,
  level = 2,
): string {
  const { language } = report.theme;
  return findingMarkdown(
    f,
    (report.evidence.get(f.id) ?? []).filter((e) => !e.retest).map((e) => e.caption),
    language,
    level,
    reportRecommendationRows(f.id, report.recommendations, project, language),
  );
}

/** The whole report as Markdown: the same content as the deck, in the same order. */
export function reportMarkdown(
  report: Pick<ReportData, 'theme' | 'findings' | 'scenarios' | 'recommendations' | 'evidence'>,
  project: Project,
): { text: string; fileName: string } {
  const { language } = report.theme;
  const R = REPORT_LABELS[language];
  const m = { ...EMPTY_MISSION, ...project.mission };
  const list = (title: string, items: string[]) =>
    items.length ? [`### ${title}\n\n${items.map((t) => `- ${t.trim()}`).join('\n')}\n`] : [];
  const status = securityStatus(report.scenarios, m);
  const { level } = status;
  const why = levelNote(R, status);
  const D = R.modalities;
  const details = [
    [D.leadAuditor, m.leadAuditor],
    [D.auditors, m.auditors.join(', ')],
    [D.client, m.client],
    [D.auditType, m.auditType],
    [D.scope, m.scope],
    [D.infraType, m.infraType],
  ].flatMap(([name, text]) =>
    text?.trim() ? [`- **${name}:** ${text.replace(/\s+/g, ' ').trim()}`] : [],
  );
  const reason = m.securityLevelReason.trim().replace(/\.$/, '');
  const meta = [formatDateRange(m.from, m.to, language), m.version.trim() && `v${m.version.trim()}`]
    .filter(Boolean)
    .join(' | ');
  const who = [m.client, m.product]
    .map((t) => t.trim())
    .filter(Boolean)
    .join(' - ');
  const byId = new Map(report.findings.map((f) => [f.id, f]));
  const reported = reportFindings(report.findings);
  const scenarios = [...report.scenarios].sort((a, b) => a.number - b.number);
  const parts = [
    `# ${R.title}: ${who || project.name.trim() || R.assessedScope}\n`,
    ...(meta ? [`${meta}\n`] : []),
    ...(details.length || m.comments.trim()
      ? [`## ${D.title}\n`, ...(details.length ? [`${details.join('\n')}\n`] : [])]
      : []),
    ...(m.comments.trim() ? [`${m.comments.trim()}\n`] : []),
    `## ${R.sections.summary}\n`,
    ...(level
      ? [
          `${R.summary.statusOf(m.product.trim() || R.assessedScope)}**${R.levels[level].name}**${reason ? `${R.summary.because}${reason}` : ''}.\n`,
        ]
      : []),
    ...(why ? [`${why}\n`] : []),
    ...list(R.summary.strengths, m.strengths),
    ...list(R.summary.weaknesses, m.weaknesses),
    ...(scenarios.length ? [`## ${R.sections.scenarios}\n`] : []),
    ...scenarios.map((s) => scenarioMarkdown(s, byId, language, 3, report.recommendations)),
    ...(reported.length ? [`## ${R.sections.vulnerabilities}\n`] : []),
    ...reported.map((f) => reportFindingMarkdown(f, report, project, 3)),
    ...planMarkdown(report.recommendations, report.theme),
  ];
  return { text: `${parts.join('\n').trimEnd()}\n`, fileName: `${baseName(project)}.md` };
}

/** The retest report as Markdown: the same content as its deck, in the same order. */
export function retestMarkdown(
  report: Pick<ReportData, 'theme' | 'findings' | 'scenarios' | 'recommendations' | 'evidence'>,
  project: Project,
): { text: string; fileName: string } {
  const { language } = report.theme;
  const R = REPORT_LABELS[language];
  const L = R.retest;
  const S = LABELS[language];
  const m = { ...EMPTY_MISSION, ...project.mission };
  const view = retestView({ ...report, mission: m });
  const why = view.before && levelNote(R, view.afterStatus);
  const who = [m.client, m.product]
    .map((t) => t.trim())
    .filter(Boolean)
    .join(' - ');
  const row = (cells: string[]) => `| ${cells.map(cell).join(' | ')} |`;
  const table = (head: string[], rows: string[][]) =>
    `${[row(head), `| ${head.map(() => '---').join(' | ')} |`, ...rows.map(row)].join('\n')}\n`;
  const refs = (list: Finding[]) => list.map(findingRef).join(', ');
  const day = (d: string | undefined) => formatDateRange(d ?? '', d ?? '', language);
  const levelName = (l: typeof view.before) => (l ? R.levels[l].name : S.scenario.notRated);
  const meta = [
    formatDateRange(view.from, view.to, language),
    m.version.trim() && `v${m.version.trim()}`,
  ]
    .filter(Boolean)
    .join(' | ');
  const said = view.findings.filter(
    (f) => retestResult(f) !== 'not-tested' && f.retest?.note.trim(),
  );
  const parts = [
    `# ${L.report}: ${who || project.name.trim() || R.assessedScope}\n`,
    ...(meta ? [`${meta}\n`] : []),
    `## ${L.resultsTitle}\n`,
    ...(view.before
      ? [`**${L.before}:** ${levelName(view.before)} → **${L.after}:** ${levelName(view.after)}\n`]
      : []),
    ...(why ? [`${why}\n`] : []),
    ...(m.retestSummary?.trim() ? [`${m.retestSummary.trim()}\n`] : []),
    table(
      [R.vulns.reference, R.vulns.vulnerability, R.vulns.severity, L.result, L.date],
      view.findings.map((f) => [
        findingRef(f),
        f.title,
        severityText(language, findingSeverity(f)),
        L.results[retestResult(f)],
        day(f.retest?.date),
      ]),
    ),
    ...(view.scenarios.length
      ? [
          `## ${L.scenariosTitle}\n`,
          table(
            [R.scenarios.reference, R.scenarios.scenario, L.after, L.fixed, L.open],
            view.scenarios.map((s) => [
              scenarioRef(s.scenario),
              s.scenario.title,
              L.states[s.state],
              refs(s.fixed),
              refs(s.open),
            ]),
          ),
        ]
      : []),
    ...(said.length ? [`## ${R.sections.vulnerabilities}\n`] : []),
    ...said.flatMap((f) => [
      `### ${findingRef(f)} ${f.title.trim() || S.untitled}\n`,
      `**${L.results[retestResult(f)]}**${f.retest?.date ? ` (${day(f.retest.date)})` : ''}\n`,
      `${f.retest?.note.trim()}\n`,
    ]),
    ...planMarkdown(view.actions, report.theme, L.actions.replace(/\*$/, '')),
  ];
  return {
    text: `${parts.join('\n').trimEnd()}\n`,
    fileName: `${baseName(project, 'retest')}.md`,
  };
}

function planMarkdown(recs: Recommendation[], theme: SlideTheme, title?: string): string[] {
  if (!recs.length) return [];
  const R = REPORT_LABELS[theme.language];
  const row = (cells: string[]) => `| ${cells.map(cell).join(' | ')} |`;
  return [
    `## ${title ?? R.sections.recommendations}\n`,
    [
      row([R.plan.ref, R.plan.name, R.plan.priority, R.appendix.classification]),
      '| --- | --- | --- | --- |',
      ...sortForPlan(recs).map((r) => {
        const q = quadrantOf(r);
        return row([
          recommendationRef(r),
          r.title,
          r.priority ? R.criteria.priority.levels[r.priority] : '',
          q ? R.quadrants[q] : '',
        ]);
      }),
    ].join('\n'),
  ];
}
