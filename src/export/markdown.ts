import { isLinear, successors } from '../scenarios/graph';
import { findingSeverity, type Finding, findingRef, findingCvss } from '../findings/model';
import type { Recommendation, RecommendationRow } from '../recommendations/model';
import { REPORT_LABELS } from '../report/labels';
import { formatDateRange } from '../report/mission';
import { type Scenario, scenarioRef, stepView } from '../scenarios/model';
import { scenarioSeverity } from '../scenarios/rating';
import { hasCodeBlock, splitCode } from '../text/markdownLite';
import { LABELS, severityText, type SlideLabels, type SlideLanguage } from '../slides/theme';

/** Markdown-lite is a subset of Markdown, so user text is kept as is. */
const block = (title: string, body: string) =>
  body.trim() ? `### ${title}\n\n${body.trim()}\n` : '';

/** The longest run of backticks in a text. */
const ticks = (t: string) => Math.max(0, ...[...t.matchAll(/`+/g)].map((m) => m[0].length));

/** A code block as Markdown, between marks its text cannot close. */
function fenced(lines: string[]): string[] {
  const mark = '`'.repeat(Math.max(3, ticks(lines.join('\n')) + 1));
  return [mark, ...lines, mark];
}

const list = (items: string[], ordered = false) =>
  items
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s, i) => {
      const mark = ordered ? `${i + 1}. ` : '- ';
      // Two spaces keep a line break; the indent keeps the line in its item.
      return (
        mark +
        splitCode(s)
          .map((part) =>
            part.type === 'code'
              ? fenced(part.lines).join('\n')
              : part.text.trim().replace(/\s*\n\s*/g, '  \n'),
          )
          .join('\n')
          .replace(/\n(?=.)/g, `\n${' '.repeat(mark.length)}`)
      );
    })
    .join('\n');

/** Code blocks written as `inline code`, line by line, where there is only room for one line. */
const inlineCode = (lines: string[], between: string) =>
  lines
    .filter((l) => l.trim())
    .map((l) => {
      const mark = '`'.repeat(ticks(l) + 1);
      const pad = l.includes('`') ? ' ' : '';
      return `${mark}${pad}${l.trimEnd()}${pad}${mark}`;
    })
    .join(between);

/** Text on one line. */
const one = (t: string) =>
  splitCode(t)
    .map((s) => (s.type === 'code' ? inlineCode(s.lines, ' ') : s.text.replace(/\s+/g, ' ').trim()))
    .join(' ');

/** Text under a bold label: next to it, or below when it has a code block. */
const labelled = (label: string, text: string) =>
  hasCodeBlock(text) ? [label, '', text.trim()] : [`${label} ${one(text)}`.trim()];

/**
 * Text for a Markdown table cell: one line, pipes escaped. Backslashes are escaped first, but not
 * inside `code`, where Markdown shows them as they are (`C:\temp` must stay one backslash).
 * Pipes are escaped everywhere: a table splits its cells on them even inside code.
 */
export function cell(t: string): string {
  const text = splitCode(t)
    .map((s) =>
      s.type === 'code'
        ? inlineCode(s.lines, '<br>')
        : s.text
            .replace(/\s+/g, ' ')
            .trim()
            .split(/(`[^`]*`)/)
            .map((part, i) => (i % 2 ? part : part.replace(/\\/g, '\\\\')))
            .join(''),
    )
    .join('<br>');
  return text.replace(/\|/g, '\\|') || '—';
}

/** A finding's linked recommendations as a Markdown table (empty when there are none). */
function recommendationTable(rows: RecommendationRow[], L: SlideLabels): string {
  if (!rows.length) return '';
  return [
    `| ${L.reference} | ${L.category} | ${L.recommendation} | ${L.description} |`,
    '| --- | --- | --- | --- |',
    ...rows.map((r) => `| ${[r.ref, r.category, r.title, r.description].map(cell).join(' | ')} |`),
  ].join('\n');
}

/** One finding as Markdown, labelled in the slide language. */
export function findingMarkdown(
  f: Finding,
  captions: string[],
  language: SlideLanguage,
  headingLevel = 2,
  recommendations: RecommendationRow[] = [],
): string {
  const L = LABELS[language];
  const severity = findingSeverity(f);
  const cvss = findingCvss(f);
  const score = cvss.score.toFixed(1);
  const label = cvss.kind === 'environmental' ? L.cvssEnvironmental : L.cvss;
  const title = (f.title.trim() || L.untitled).replace(/\n+/g, ' ');
  const lines = [
    `${'#'.repeat(headingLevel)} ${findingRef(f)} ${title}`,
    '',
    severity === 'NotRated'
      ? `**${L.severityLabel}:** ${L.scenario.notRated}`
      : `**${L.severityLabel}:** ${L.severity[severity]} (${label} ${score}, \`${cvss.vector}\`)`,
  ];
  const reason = f.severityOverride?.justification.trim();
  if (reason) lines.push('', ...labelled(`**${L.overrideReason}:**`, reason));
  if (f.retest) {
    const R = REPORT_LABELS[language].retest;
    const date = formatDateRange(f.retest.date, f.retest.date, language);
    const note = f.retest.note.trim();
    const what = `${R.results[f.retest.result]}${date ? ` (${date})` : ''}`;
    lines.push('', ...labelled(`**${R.title}:** ${what}${note ? '.' : ''}`, note));
  }
  const sections = [
    block(L.assets, list(f.assets)),
    block(L.description, f.description),
    block(L.impact, f.impact),
    block(L.steps, list(f.steps, true)),
    block(L.recommendations, recommendationTable(recommendations, L)),
    block(L.references, list(f.references)),
    block(
      L.evidence,
      [
        list(captions.map((c, i) => `${L.figure} ${i + 1}${c.trim() ? `: ${c.trim()}` : ''}`)),
        captions.length ? (f.evidenceCaption?.replace(/\s+/g, ' ').trim() ?? '') : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
    ),
  ].filter(Boolean);
  // Sub-headings follow the finding heading level.
  const sub = '#'.repeat(headingLevel + 1);
  return (
    (
      lines.join('\n') +
      '\n\n' +
      sections.map((s) => s.replace(/^### /, `${sub} `)).join('\n')
    ).trimEnd() + '\n'
  );
}

/** One attack scenario as Markdown: header, ordered path, context and "Break the chain". */
export function scenarioMarkdown(
  s: Scenario,
  findings: Map<string, Finding>,
  language: SlideLanguage,
  headingLevel = 2,
  recs: Recommendation[] = [],
): string {
  const L = LABELS[language];
  const S = L.scenario;
  const h = '#'.repeat(headingLevel);
  const sub = '#'.repeat(headingLevel + 1);
  const views = s.steps.map((st) => stepView(st, findings, recs));
  const name = (i: number) => {
    const v = views[i];
    const st = s.steps[i];
    if (!v || !st || v.missing) return `*${S.missing}*`;
    if (st.kind === 'finding') {
      const sev = v.severity ? ` (${severityText(language, v.severity)})` : '';
      return `**${v.tag} ${one(v.title) || L.untitled}**${sev}`;
    }
    return `**${S.technique}: ${one(v.title) || '…'}**${v.tag ? ` (${v.tag})` : ''}`;
  };
  const lines = [
    `${h} ${scenarioRef(s)} ${one(s.title) || S.untitled}`,
    '',
    scenarioRatingLine(s, S),
    '',
    `**${S.start}:** ${one(s.start) || '—'}`,
    '',
    `**${S.goal}:** ${one(s.goal) || '—'}`,
  ];
  if (s.context.trim()) lines.push('', `${sub} ${S.context}`, '', s.context.trim());
  if (s.steps.length) {
    lines.push('', `${sub} ${S.path}`, '');
    const succ = successors(s.steps);
    const branching = !isLinear(succ);
    s.steps.forEach((st, i) => {
      const gains = one(st.gains) ? ` → ${S.gains}: ${one(st.gains)}` : '';
      const breaker = st.chainBreaker ? ` · *${S.chainBreaker}*` : '';
      // Branching scenarios say where each step leads (step numbers, or the goal).
      const next = succ[i] ?? [];
      const leads = !branching
        ? ''
        : ` (${S.leadsTo}: ${next.length ? next.map((j) => j + 1).join(', ') : S.goal.toLowerCase()})`;
      lines.push(`${i + 1}. ${name(i)}${gains}${breaker}${leads}`);
      if (st.note.trim()) lines.push(`   ${one(st.note)}`);
    });
  }
  const breakers = s.steps.flatMap((st, i) => {
    if (!st.chainBreaker) return [];
    const advice = one(st.note) || one(views[i]?.recommendation ?? '');
    return [`- ${name(i)}${advice ? `: ${advice}` : ''}`];
  });
  if (breakers.length) lines.push('', `${sub} ${S.breakChain}`, '', ...breakers);
  return lines.join('\n') + '\n';
}

/** "**Severity:** Major · **Exploitability:** Likely · **Impact:** Significant", or "Not rated". */
function scenarioRatingLine(s: Scenario, S: SlideLabels['scenario']): string {
  const e = s.exploitability;
  const i = s.impact;
  const severity = e && i ? S.levels.severity[scenarioSeverity(e, i)] : S.notRated;
  return [
    `**${S.severity}:** ${severity}`,
    `**${S.exploitability}:** ${e ? S.levels.exploitability[e] : S.notRated}`,
    `**${S.impact}:** ${i ? S.levels.impact[i] : S.notRated}`,
  ].join(' · ');
}
