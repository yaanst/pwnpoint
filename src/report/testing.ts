import type { Finding, Project } from '../findings/model';
import type { Recommendation } from '../recommendations/model';
import type { Scenario } from '../scenarios/model';
import type { EvidenceRef, Slide, TextElement } from '../slides/layout';
import { SAMPLE_PROJECT } from '../slides/sample';
import { fakeMeasure } from '../slides/testing';
import type { Measure } from '../slides/wrap';
import { DEFAULT_THEME, type SlideTheme } from '../slides/theme';
import { buildReportDeck, slidesOf } from './deck';

/** Tests only: one record's slides, taken from the report deck like previews and exports do. */

export function findingSlidesOf(
  finding: Finding,
  o: {
    project?: Project;
    evidence?: EvidenceRef[];
    recommendations?: Recommendation[];
    theme?: SlideTheme;
  } = {},
): Slide[] {
  const deck = buildReportDeck(
    {
      project: o.project ?? SAMPLE_PROJECT,
      findings: [finding],
      scenarios: [],
      evidence: new Map([[finding.id, o.evidence ?? []]]),
      recommendations: o.recommendations ?? [],
      draftId: finding.id,
    },
    o.theme ?? DEFAULT_THEME,
    fakeMeasure,
  );
  return slidesOf(deck, 'finding', finding.id).map((p) => p.slide);
}

export function scenarioSlidesOf(
  scenario: Scenario,
  findings: Finding[] = [],
  o: { theme?: SlideTheme; recommendations?: Recommendation[]; measure?: Measure } = {},
): Slide[] {
  const deck = buildReportDeck(
    {
      project: SAMPLE_PROJECT,
      findings,
      scenarios: [scenario],
      recommendations: o.recommendations ?? [],
    },
    o.theme ?? DEFAULT_THEME,
    o.measure ?? fakeMeasure,
  );
  return slidesOf(deck, 'scenario', scenario.id).map((p) => p.slide);
}

export const texts = (s: Slide | undefined, role?: string): TextElement[] =>
  (s?.elements ?? []).filter(
    (e): e is TextElement => e.kind === 'text' && (role === undefined || e.role === role),
  );
/** The text of an element as written, one string per paragraph. */
export const paragraphsOf = (e: TextElement | undefined): string[] =>
  (e?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join(''));
/** Every text of a slide. */
export const allText = (s: Slide | undefined): string =>
  texts(s)
    .map((e) => paragraphsOf(e).join(' / '))
    .join(' | ');
