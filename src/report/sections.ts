import { type Finding, sortForReport } from '../findings/model';
import {
  QUADRANTS,
  type Quadrant,
  quadrantOf,
  type Recommendation,
  recommendationRef,
  sortForPlan,
} from '../recommendations/model';
import { type Scenario, scenarioRef } from '../scenarios/model';
import { RATINGS, scenarioSeverity, SEVERITY_COLOURS } from '../scenarios/rating';
import { countLines, LINE_HEIGHT, ptToIn, type SlideElement, textBox } from '../slides/layout';
import { LABELS } from '../slides/theme';
import {
  type Cell,
  CONTENT_BOTTOM,
  CONTENT_TOP,
  CONTENT_W,
  type Ctx,
  fitTable,
  MARGIN,
  para,
} from './draw';
import type { MissionDetails } from './mission';

/** Report deck section slides: the scenario matrix and the action plan. Pure. */

export { MAX_FINDING_IMAGES } from './findingSlides';

/** What a content slide needs before the header is added: title, body and warnings. */
export interface SlideBody {
  title: string;
  elements: SlideElement[];
  warnings: string[];
}

const scenarioOrder = (a: Scenario, b: Scenario) => {
  const rank = (s: Scenario) =>
    s.exploitability && s.impact
      ? ['Minor', 'Moderate', 'Major', 'Severe'].indexOf(
          scenarioSeverity(s.exploitability, s.impact),
        )
      : -1;
  return rank(b) - rank(a) || a.number - b.number;
};

export const scenarioSeverityCell = (ctx: Ctx, s: Scenario): Cell => {
  const S = LABELS[ctx.theme.language].scenario;
  if (!s.exploitability || !s.impact) {
    return { text: S.notRated, align: 'center', color: ctx.theme.colors.muted };
  }
  const sev = scenarioSeverity(s.exploitability, s.impact);
  const c = ctx.theme.severity[SEVERITY_COLOURS[sev]];
  return { text: S.levels.severity[sev], fill: c.bg, color: c.fg, align: 'center', bold: true };
};

// --- Attack scenarios -------------------------------------------------------------------

export function scenarioSummary(ctx: Ctx, scenarios: Scenario[]): SlideBody[] {
  const L = ctx.L.scenarios;
  const S = LABELS[ctx.theme.language].scenario;
  const elements: SlideElement[] = [];
  const small = ctx.pt(10);

  // Exploitability × impact matrix, each scenario's reference in its cell.
  const cell = 0.92;
  const gx = MARGIN + 1.15;
  const gy = CONTENT_TOP + 0.35;
  elements.push(
    textBox(
      [para(L.exploitabilityAxis, true)],
      {
        role: 'axis',
        x: MARGIN,
        y: CONTENT_TOP,
        w: 3,
        h: 0.3,
        sizePt: small,
        color: ctx.style.primary,
        ...ctx.body,
      },
      ctx.measure,
    ),
  );
  [...RATINGS].reverse().forEach((e, row) => {
    const y = gy + row * cell;
    elements.push(
      textBox(
        [para(S.levels.exploitability[e])],
        {
          role: 'axis-label',
          x: MARGIN,
          y,
          w: 1.1,
          h: cell,
          sizePt: small,
          color: ctx.theme.colors.text,
          align: 'right',
          valign: 'middle',
          ...ctx.body,
        },
        ctx.measure,
      ),
    );
    RATINGS.forEach((imp, col) => {
      const sev = scenarioSeverity(e, imp);
      const c = ctx.theme.severity[SEVERITY_COLOURS[sev]];
      const x = gx + col * cell;
      elements.push({
        kind: 'rect',
        x,
        y,
        w: cell,
        h: cell,
        fill: c.bg,
        stroke: ctx.background,
        strokePt: 1,
      });
      const here = scenarios
        .filter((s) => s.exploitability === e && s.impact === imp)
        .sort((a, b) => a.number - b.number)
        .map((s) => scenarioRef(s));
      if (here.length) {
        const shown = here.length > 3 ? [...here.slice(0, 2), `+${here.length - 2}`] : here;
        elements.push(
          textBox(
            shown.map((r) => para(r, true)),
            {
              role: 'matrix-ref',
              x: x + 0.03,
              y: y + 0.03,
              w: cell - 0.06,
              h: cell - 0.06,
              sizePt: small,
              color: c.fg,
              align: 'center',
              valign: 'middle',
              ...ctx.body,
            },
            ctx.measure,
          ),
        );
      }
    });
  });
  const gridBottom = gy + 5 * cell;
  RATINGS.forEach((imp, col) => {
    elements.push(
      textBox(
        [para(S.levels.impact[imp])],
        {
          role: 'axis-label',
          x: gx + col * cell,
          y: gridBottom + 0.05,
          w: cell,
          h: ptToIn(small) * LINE_HEIGHT * 2,
          sizePt: small,
          color: ctx.theme.colors.text,
          align: 'center',
          ...ctx.body,
        },
        ctx.measure,
      ),
    );
  });
  elements.push(
    textBox(
      [para(L.impactAxis, true)],
      {
        role: 'axis',
        x: gx,
        y: gridBottom + 0.5,
        w: 5 * cell,
        h: 0.3,
        sizePt: small,
        color: ctx.style.primary,
        align: 'right',
        ...ctx.body,
      },
      ctx.measure,
    ),
  );

  // The scenarios, worst first.
  const x = gx + 5 * cell + 0.5;
  const w = MARGIN + CONTENT_W - x;
  const widths = [1.3, w - 1.3 - 1.6, 1.6];
  const head: Cell[][] = [
    [L.reference, L.scenario, L.severity].map((text): Cell => ({
      text,
      fill: ctx.style.primary,
      color: ctx.style.onPrimary,
      bold: true,
      align: 'center',
    })),
  ];
  const rows = [...scenarios]
    .sort(scenarioOrder)
    .map((s): Cell[] => [
      { text: scenarioRef(s), align: 'center', bold: true },
      { text: s.title.trim() || S.untitled },
      scenarioSeverityCell(ctx, s),
    ]);
  const bodies: SlideBody[] = [];
  let rest = rows;
  while (rest.length) {
    const first = !bodies.length;
    const t = fitTable(
      ctx,
      first ? x : MARGIN,
      CONTENT_TOP,
      first ? widths : [1.6, CONTENT_W - 3.6, 2],
      head,
      rest,
      { split: true },
    );
    bodies.push({
      title: L.title,
      elements: [...(first ? elements : []), ...(t.table?.elements ?? [])],
      warnings: [],
    });
    rest = t.rest;
  }
  return bodies;
}

/** Findings shown in the report: validated ones, in report order. */
export const reportFindings = (findings: Finding[]) =>
  sortForReport(findings.filter((f) => f.status === 'validated'));

// --- Action plan --------------------------------------------------------------------------

/** Fill of each action-plan quadrant: soft tints that read well with dark text. */
const QUADRANT_FILL: Record<Quadrant, string> = {
  'quick-win': '#ccf5dc',
  'heavy-project': '#ffcfc8',
  'side-action': '#ebf8c8',
  'can-be-delayed': '#e2dcf7',
};
const QUADRANT_HEAD: Record<Quadrant, string> = {
  'quick-win': '#8fe3ae',
  'heavy-project': '#ff9f92',
  'side-action': '#d2eb86',
  'can-be-delayed': '#c0b4ec',
};
const QUADRANT_TEXT = '#1a1d23';

export function actionPlan(
  ctx: Ctx,
  recs: Recommendation[],
  m: MissionDetails,
  title = ctx.L.plan.title,
): SlideBody[] {
  const L = ctx.L.plan;
  const ordered = sortForPlan(recs);
  const tableW = 6.0;
  const widths = [1.6, tableW - 1.6 - 2.0, 2.0];
  const head: Cell[][] = [
    [L.ref, L.name, L.priority].map((text): Cell => ({
      text,
      fill: ctx.style.primary,
      color: ctx.style.onPrimary,
      bold: true,
      align: 'center',
    })),
  ];
  const prioColour = {
    3: ctx.theme.severity.High.bg,
    2: ctx.theme.colors.text,
    1: ctx.theme.colors.text,
  };
  const rows = ordered.map((r): Cell[] => [
    { text: recommendationRef(r), align: 'center' },
    { text: r.title.trim() || '—' },
    r.priority
      ? {
          text: ctx.L.criteria.priority.levels[r.priority],
          align: 'center',
          bold: true,
          color: prioColour[r.priority],
        }
      : { text: '—', align: 'center' },
  ]);
  const small = ctx.pt(8);
  const noteLine = ptToIn(small) * LINE_HEIGHT;
  const unrated = ordered.filter((r) => !quadrantOf(r));
  const notes = [
    ...(unrated.length
      ? [para(L.unclassified(unrated.map(recommendationRef).join(', ')), true)]
      : []),
    para(L.footnote(m.client.trim())),
  ];
  const noteFont = { ...ctx.body, sizePt: small };
  const noteLines = Math.min(6, countLines(notes, CONTENT_W, noteFont, ctx.measure));
  const footnoteY = CONTENT_BOTTOM - noteLines * noteLine;
  const maxBottom = footnoteY - 0.15;

  // Quadrants: quick win and heavy project on top (priority 3), then side action and delayed.
  const qx = MARGIN + tableW + 0.4;
  const gap = 0.1;
  const qw = (MARGIN + CONTENT_W - qx - gap) / 2;
  const hh = 0.35;
  const qh = (maxBottom - CONTENT_TOP - 2 * hh - gap) / 2;
  const elements: SlideElement[] = [];
  QUADRANTS.forEach((q, i) => {
    const x = qx + (i % 2) * (qw + gap);
    const y = CONTENT_TOP + Math.floor(i / 2) * (hh + qh + gap);
    const here = ordered.filter((r) => quadrantOf(r) === q);
    elements.push(
      { kind: 'rect', x, y, w: qw, h: hh + qh, fill: QUADRANT_FILL[q] },
      { kind: 'rect', x, y, w: qw, h: hh, fill: QUADRANT_HEAD[q] },
      textBox(
        [para(ctx.L.quadrants[q], true)],
        {
          role: 'quadrant-title',
          x,
          y,
          w: qw,
          h: hh,
          sizePt: ctx.pt(12),
          color: QUADRANT_TEXT,
          align: 'center',
          valign: 'middle',
          ...ctx.body,
        },
        ctx.measure,
      ),
    );
    if (!here.length) return;
    const box = {
      role: 'quadrant-refs',
      x: x + 0.12,
      y: y + hh + 0.1,
      w: qw - 0.24,
      h: qh - 0.2,
      sizePt: ctx.pt(10),
      color: QUADRANT_TEXT,
      ...ctx.body,
    };
    // References with their names; references only when there are too many for the quadrant.
    const named = textBox(
      here.map((r) => ({
        runs: [{ text: recommendationRef(r), bold: true }, { text: `  ${r.title.trim()}` }],
      })),
      box,
      ctx.measure,
    );
    elements.push(
      named.hiddenLines
        ? textBox([para(here.map(recommendationRef).join(', '))], box, ctx.measure)
        : named,
    );
  });
  elements.push(
    textBox(
      notes,
      {
        role: 'footnote',
        x: MARGIN,
        y: footnoteY,
        w: CONTENT_W,
        h: noteLines * noteLine,
        sizePt: small,
        color: ctx.theme.colors.muted,
        ...ctx.body,
      },
      ctx.measure,
    ),
  );
  const warnings = unrated.length
    ? [`${unrated.length} recommendation(s) are not rated and are left out of the quadrants.`]
    : [];
  const bodies: SlideBody[] = [];
  let rest = rows;
  while (rest.length) {
    const first = !bodies.length;
    const t = fitTable(
      ctx,
      MARGIN,
      CONTENT_TOP,
      first ? widths : [1.6, CONTENT_W - 3.6, 2],
      head,
      rest,
      { split: true, ...(first ? { maxBottom } : {}) },
    );
    bodies.push({
      title,
      elements: [...(t.table?.elements ?? []), ...(first ? elements : [])],
      warnings: first ? warnings : [],
    });
    rest = t.rest;
  }
  return bodies;
}
