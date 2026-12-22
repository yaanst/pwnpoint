import { langTag, PPTX_TYPE, safeFileName } from '../export/collect';
import { cell, findingMarkdown, scenarioMarkdown } from '../export/markdown';
import { buildPptx } from '../export/pptx';
import type { Finding, Project } from '../findings/model';
import {
  quadrantOf,
  type Recommendation,
  recommendationRef,
  sortForPlan,
} from '../recommendations/model';
import type { Slide } from '../slides/layout';
import type { SlideTheme } from '../slides/theme';
import { REPORT_LABELS, reportRecommendationRows } from './labels';
import { EMPTY_MISSION, formatDateRange, securityStatus } from './mission';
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

const baseName = (project: Project) => `${safeFileName(project.name, 'audit')}-report`;

/** The whole report as a PowerPoint file. `report` must come from the hook without `edited`. */
export function reportPptx(
  report: Pick<ReportData, 'deck' | 'theme' | 'bytes'>,
  project: Project,
): { blob: Blob; fileName: string; slides: number } {
  const m = project.mission;
  const title = [m?.client, m?.product]
    .map((t) => t?.trim())
    .filter(Boolean)
    .join(' ');
  return {
    blob: slidesPptx(report.deck.slides, report, title || project.name),
    fileName: `${baseName(project)}.pptx`,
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
    (report.evidence.get(f.id) ?? []).map((e) => e.caption),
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
  const { level } = securityStatus(report.scenarios);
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
    `## ${R.sections.summary}\n`,
    ...(level
      ? [
          `${R.summary.statusOf(m.product.trim() || R.assessedScope)}**${R.levels[level].name}**${reason ? `${R.summary.because}${reason}` : ''}.\n`,
        ]
      : []),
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

function planMarkdown(recs: Recommendation[], theme: SlideTheme): string[] {
  if (!recs.length) return [];
  const R = REPORT_LABELS[theme.language];
  const row = (cells: string[]) => `| ${cells.map(cell).join(' | ')} |`;
  return [
    `## ${R.sections.recommendations}\n`,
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
