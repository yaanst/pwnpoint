import { findingCvss, findingRef, findingSeverity, sortForReport } from '../findings/model';
import { scenarioRef } from '../scenarios/model';
import { type SlideElement, textBox, toParagraphs } from '../slides/layout';
import { LABELS } from '../slides/theme';
import { LEVEL_SEVERITY } from './appendix';
import {
  type Cell,
  CONTENT_BOTTOM,
  CONTENT_TOP,
  CONTENT_W,
  countTiles,
  type Ctx,
  fitTable,
  headRow,
  MARGIN,
  para,
  TILE_H,
} from './draw';
import { resultCell, resultColours, severityCell } from './findingSlides';
import { fillWidth, type TextBlock } from './flow';
import { formatDateRange, type MissionDetails, type SecurityLevel } from './mission';
import { RETEST_ORDER, retestResult, type RetestView, type ScenarioState } from './retest';
import { scenarioSeverityCell, type SlideBody } from './sections';

/** Slides of the retest report that the audit report does not have. Pure. */

/** The security level before and after, as two boxes joined by an arrow. */
function levelChange(
  ctx: Ctx,
  view: RetestView,
  y: number,
): { elements: SlideElement[]; h: number } {
  const L = ctx.L.retest;
  const h = 0.72;
  const gap = 0.9;
  const w = (CONTENT_W - gap) / 2;
  const box = (x: number, label: string, level: SecurityLevel | null): SlideElement[] => {
    const c = level
      ? ctx.theme.severity[LEVEL_SEVERITY[level]]
      : { bg: ctx.style.light, fg: ctx.theme.colors.text };
    const name = level ? ctx.L.levels[level].name : LABELS[ctx.theme.language].scenario.notRated;
    const text = (
      value: string,
      role: string,
      dx: number,
      tw: number,
      size: number,
      bold = false,
    ) =>
      textBox(
        [para(value, bold)],
        {
          role,
          x: x + dx,
          y,
          w: tw,
          h,
          sizePt: ctx.pt(size),
          color: c.fg,
          align: bold ? 'right' : 'left',
          valign: 'middle',
          ...ctx.body,
        },
        ctx.measure,
      );
    return [
      { kind: 'rect', x, y, w, h, fill: c.bg },
      text(label, 'level-label', 0.2, 2.3, 12),
      text(name, 'level-name', 2.5, w - 2.7, 16, true),
    ];
  };
  return {
    h,
    elements: [
      ...box(MARGIN, L.before, view.before),
      {
        kind: 'line',
        x1: MARGIN + w + 0.15,
        y1: y + h / 2,
        x2: MARGIN + w + gap - 0.15,
        y2: y + h / 2,
        color: ctx.style.primary,
        widthPt: 2,
        arrowEnd: true,
      },
      ...box(MARGIN + w + gap, L.after, view.after),
    ],
  };
}

/** Counts per result, security level, conclusion, then every vulnerability in one table. */
export function retestResults(ctx: Ctx, view: RetestView, m: MissionDetails): SlideBody[] {
  const L = ctx.L.retest;
  const V = ctx.L.vulns;
  const first: SlideElement[] = countTiles(
    ctx,
    RETEST_ORDER.map((r) => ({
      label: L.results[r],
      count: view.counts[r],
      ...resultColours(ctx, r),
    })),
  );
  const warnings: string[] = [];
  let y = CONTENT_TOP + TILE_H + 0.2;
  if (view.before) {
    const change = levelChange(ctx, view, y);
    first.push(...change.elements);
    y += change.h + 0.2;
    // The level comes from the scenarios alone: a severe vulnerability in none of them is missed.
    const tooSevere =
      view.after === 'Satisfactory'
        ? ['Critical', 'High']
        : view.after === 'Pass'
          ? ['Critical']
          : [];
    const severe = sortForReport(
      view.findings.filter(
        (f) => retestResult(f) !== 'fixed' && tooSevere.includes(findingSeverity(f)),
      ),
    );
    if (severe.length) {
      warnings.push(
        `The security level after the retest is ${view.after}, but ${severe.map(findingRef).join(', ')} ${severe.length === 1 ? 'is' : 'are'} still open. Check the scenarios that use ${severe.length === 1 ? 'it' : 'them'}.`,
      );
    }
  }

  const dated = view.findings.some((f) => f.retest?.date);
  const widths = [1.6, CONTENT_W - 1.6 - 1.3 - 1.1 - 2 - (dated ? 2 : 0), 1.3, 1.1, 2];
  if (dated) widths.push(2);
  const head = [
    headRow(ctx, [
      V.reference,
      V.vulnerability,
      V.severity,
      V.score,
      L.result,
      ...(dated ? [L.date] : []),
    ]),
  ];
  let rows = view.findings.map((f): Cell[] => {
    const day = f.retest?.date ?? '';
    return [
      { text: findingRef(f), align: 'center', bold: true },
      { text: f.title.trim() || LABELS[ctx.theme.language].untitled },
      severityCell(ctx, f),
      {
        text: findingSeverity(f) === 'NotRated' ? '–' : findingCvss(f).score.toFixed(1),
        align: 'center',
      },
      resultCell(ctx, retestResult(f)),
      ...(dated
        ? [{ text: formatDateRange(day, day, ctx.theme.language) || '–', align: 'center' as const }]
        : []),
    ];
  });

  const paragraphs = toParagraphs(m.retestSummary ?? '');
  let blocks: TextBlock[] = paragraphs.length
    ? [{ label: L.conclusion, role: 'retest-conclusion', paragraphs }]
    : [];
  const bodies: SlideBody[] = [];
  while (!bodies.length || blocks.length || rows.length) {
    const fresh = bodies.length > 0;
    const elements = fresh ? [] : first;
    if (fresh) y = CONTENT_TOP;
    if (blocks.length) {
      const text = fillWidth(ctx, blocks, { x: MARGIN, y, w: CONTENT_W, h: CONTENT_BOTTOM - y });
      elements.push(...text.elements);
      blocks = text.rest;
      y = text.bottom + 0.25;
    }
    if (!blocks.length) {
      // A row is only cut on a slide of its own.
      const t = fitTable(ctx, MARGIN, y, widths, head, rows, { split: y === CONTENT_TOP });
      elements.push(...(t.table?.elements ?? []));
      rows = t.rest;
    }
    bodies.push({ title: L.resultsTitle, elements, warnings: fresh ? [] : warnings });
  }
  return bodies;
}

/** Which attack scenarios still work, and thanks to which vulnerabilities. */
export function retestScenarios(ctx: Ctx, view: RetestView): SlideBody[] {
  const L = ctx.L.retest;
  const S = LABELS[ctx.theme.language].scenario;
  const { Low, Medium, High } = ctx.theme.severity;
  const colours: Record<ScenarioState, { bg: string; fg: string }> = {
    broken: Low,
    reduced: Medium,
    possible: High,
  };
  const widths = [1.3, CONTENT_W - 1.3 - 1.4 - 2.3 - 2.2 - 2.2, 1.4, 2.3, 2.2, 2.2];
  const head = [
    headRow(ctx, [
      ctx.L.scenarios.reference,
      ctx.L.scenarios.scenario,
      L.initialSeverity,
      L.after,
      L.fixed,
      L.open,
    ]),
  ];
  const order: ScenarioState[] = ['possible', 'reduced', 'broken'];
  let rows = order.flatMap((state) =>
    view.scenarios
      .filter((s) => s.state === state)
      .map((s): Cell[] => [
        { text: scenarioRef(s.scenario), align: 'center', bold: true },
        { text: s.scenario.title.trim() || S.untitled },
        scenarioSeverityCell(ctx, s.scenario),
        {
          text: L.states[state],
          fill: colours[state].bg,
          color: colours[state].fg,
          align: 'center',
          bold: true,
        },
        { text: s.fixed.map(findingRef).join(', ') || '–', align: 'center' },
        { text: s.open.map(findingRef).join(', ') || '–', align: 'center' },
      ]),
  );
  const bodies: SlideBody[] = [];
  while (rows.length) {
    const t = fitTable(ctx, MARGIN, CONTENT_TOP, widths, head, rows, { split: true });
    bodies.push({ title: L.scenariosTitle, elements: t.table?.elements ?? [], warnings: [] });
    rows = t.rest;
  }
  return bodies;
}
