import type { Finding } from '../findings/model';
import type { Recommendation } from '../recommendations/model';
import { type FlowPart, flowPages } from '../scenarios/layout';
import { type Scenario, scenarioRef, stepView } from '../scenarios/model';
import {
  LINE_HEIGHT,
  type Paragraph,
  ptToIn,
  type SlideElement,
  textBox,
  toParagraphs,
} from '../slides/layout';
import { LABELS } from '../slides/theme';
import {
  type Cell,
  CONTENT_BOTTOM,
  CONTENT_TOP,
  CONTENT_W,
  type Ctx,
  headRow,
  MARGIN,
  para,
  table,
} from './draw';
import { bodyLine, fillWidth, type TextBlock } from './flow';
import { scenarioSeverityCell, type SlideBody } from './sections';

/** One attack scenario: ratings on top, the attack path, then the fixes that break it. Pure. */

/** Taller ratings leave too little room for the attack path: they get their own slide. */
const MAX_RATINGS_H = 2;
const MAX_FIXES_H = 2;
const GAP = 0.2;
const TITLE_H = 0.4;
const PAD = 0.15;

function ratings(ctx: Ctx, s: Scenario) {
  const L = ctx.L.scenarios;
  const S = LABELS[ctx.theme.language].scenario;
  const rating = (level: string | undefined, why: string): Cell => ({
    text: [para(level ?? S.notRated, true), ...toParagraphs(why)],
    valign: 'top',
  });
  const context = toParagraphs(s.context);
  const why = (t: string) => (t.trim() ? 3 : 0);
  // The severity, both ratings with their rationale, and the description, sharing the width.
  const share = [why(s.exploitabilityRationale), why(s.impactRationale), context.length ? 4.2 : 0];
  const min = [1.7, 1.7, context.length ? 1.7 : 0];
  const free = CONTENT_W - 1.5 - min.reduce((a, b) => a + b, 0);
  const total = share.reduce((a, b) => a + b, 0);
  const widths = min.map(
    (m, i) => m + (free * (total ? (share[i] ?? 0) : i < 2 ? 1 : 0)) / (total || 2),
  );
  const row: Cell[] = [
    { ...scenarioSeverityCell(ctx, s), sizePt: 12 },
    rating(
      s.exploitability && S.levels.exploitability[s.exploitability],
      s.exploitabilityRationale,
    ),
    rating(s.impact && S.levels.impact[s.impact], s.impactRationale),
  ];
  const head = [L.severity, S.exploitability, S.impact];
  if (context.length) {
    row.push({
      valign: 'top',
      text: context.map((p) => (p.bullet ? { runs: [{ text: '•  ' }, ...p.runs] } : p)),
    });
    head.push(L.description);
  } else widths.pop();
  return { widths: [1.5, ...widths], head: [headRow(ctx, head)], rows: [row] };
}

/** "Break the chain": each chain breaker with its note, or the recommendations linked to it. */
function fixes(
  ctx: Ctx,
  s: Scenario,
  findings: Map<string, Finding>,
  recs: Recommendation[],
): Paragraph[] {
  const S = LABELS[ctx.theme.language].scenario;
  return s.steps.flatMap((step, i): Paragraph[] => {
    if (!step.chainBreaker) return [];
    const v = stepView(step, findings, recs);
    const name = v.missing ? S.missing : [v.tag, v.title].filter(Boolean).join(' ');
    const advice = toParagraphs(step.note.trim() || v.recommendation).flatMap((p, k) => [
      ...(k ? [{ text: ' ' }] : []),
      ...p.runs,
    ]);
    return [
      {
        bullet: true,
        runs: [
          { text: `${i + 1}. ${name}`, bold: true },
          ...(advice.length ? [{ text: ': ' }, ...advice] : []),
        ],
      },
    ];
  });
}

export function scenarioSlides(
  ctx: Ctx,
  s: Scenario,
  findings: Map<string, Finding>,
  recs: Recommendation[],
): SlideBody[] {
  const L = ctx.L.scenarios;
  const S = LABELS[ctx.theme.language].scenario;
  const title = `${scenarioRef(s)} – ${s.title.trim() || S.untitled}`;
  const bodies: SlideBody[] = [];
  const add = (elements: SlideElement[], warnings: string[] = []) =>
    bodies.push({ title, elements, warnings });

  const r = ratings(ctx, s);
  const opts = { sizePt: 10, minRowH: 0.3 };
  let top = CONTENT_TOP;
  let above: SlideElement[] = [];
  const whole = table(ctx, MARGIN, CONTENT_TOP, r.widths, [...r.head, ...r.rows], opts);
  if (whole.bottom - CONTENT_TOP <= MAX_RATINGS_H) {
    above = whole.elements;
    top = whole.bottom + GAP;
  } else {
    // Long texts: the ratings alone in the table, the texts under it over the whole width.
    const brief = { ...s, context: '', exploitabilityRationale: '', impactRationale: '' };
    const b = ratings(ctx, brief);
    const short = table(ctx, MARGIN, CONTENT_TOP, b.widths, [...b.head, ...b.rows], opts);
    let blocks: TextBlock[] = (
      [
        [L.description, s.context],
        [`${S.exploitability} – ${L.rationale}`, s.exploitabilityRationale],
        [`${S.impact} – ${L.rationale}`, s.impactRationale],
      ] as const
    )
      .map(([label, text]) => ({ label, role: 'section', paragraphs: toParagraphs(text) }))
      .filter((x) => x.paragraphs.length);
    let y = short.bottom + GAP;
    let before = short.elements;
    while (blocks.length) {
      const text = fillWidth(ctx, blocks, { x: MARGIN, y, w: CONTENT_W, h: CONTENT_BOTTOM - y });
      add([...before, ...text.elements]);
      blocks = text.rest;
      y = CONTENT_TOP;
      before = [];
    }
  }

  // The fixes sit under the attack path, or on their own slides when they are long.
  const lines = fixes(ctx, s, findings, recs);
  const strip = 0.07;
  const inner = CONTENT_W - strip - 2 * PAD;
  const block: TextBlock[] = lines.length ? [{ role: 'fixes', paragraphs: lines }] : [];
  const headH = bodyLine(ctx) + 0.05;
  const room = { x: MARGIN + strip + PAD, y: 0, w: inner, h: MAX_FIXES_H };
  const measured = fillWidth(ctx, block, room);
  const fixesFit = lines.length > 0 && !measured.rest.length;
  let under = fixesFit;
  const fixesH = fixesFit ? measured.bottom + headH + 2 * 0.1 : 0;
  const fixesTitle = (x: number, y: number) =>
    textBox(
      [para(L.fixes, true)],
      {
        role: 'heading',
        x,
        y,
        w: inner,
        h: ptToIn(ctx.pt(12)) * LINE_HEIGHT,
        sizePt: ctx.pt(12),
        color: ctx.style.primary,
        ...ctx.body,
      },
      ctx.measure,
    );
  const fixesBand = (): SlideElement[] => {
    if (!under) return [];
    const y = CONTENT_BOTTOM - fixesH;
    const text = fillWidth(ctx, block, { ...room, y: y + 0.1 + headH });
    return [
      { kind: 'rect', x: MARGIN, y, w: CONTENT_W, h: fixesH, fill: ctx.style.light },
      { kind: 'rect', x: MARGIN, y, w: strip, h: fixesH, fill: ctx.style.accent },
      fixesTitle(room.x, y + 0.08),
      ...text.elements,
    ];
  };

  // The box around the attack path on each slide, and the area inside it.
  const frame = (part: FlowPart) => {
    const y = part === 'only' || part === 'first' ? top : CONTENT_TOP;
    const last = part === 'only' || part === 'last';
    const bottom = CONTENT_BOTTOM - (last && under ? fixesH + GAP : 0);
    return { x: MARGIN, y, w: CONTENT_W, h: bottom - y };
  };
  const boxed = (part: FlowPart, texts: { left: string; right?: string }): SlideElement[] => {
    const f = frame(part);
    const small = ctx.pt(10);
    const label = (
      text: string,
      role: string,
      x: number,
      w: number,
      bold: boolean,
      right = false,
    ) =>
      textBox(
        [para(text, bold)],
        {
          role,
          x,
          y: f.y + 0.1,
          w,
          h: ptToIn(bold ? ctx.pt(12) : small) * LINE_HEIGHT,
          sizePt: bold ? ctx.pt(12) : small,
          color: bold ? ctx.style.primary : ctx.theme.colors.muted,
          align: right ? 'right' : 'left',
          ...ctx.body,
        },
        ctx.measure,
      );
    return [
      {
        kind: 'rect',
        ...f,
        fill: ctx.background,
        stroke: ctx.style.primary,
        strokePt: 1,
      },
      label(L.main, 'main-scenario', f.x + PAD, 2.6, true),
      ...(texts.left
        ? [label(texts.left, 'path-ends', f.x + 2.9, texts.right ? 6 : f.w - 3.05, false)]
        : []),
      ...(texts.right
        ? [label(texts.right, 'continued', f.x + f.w - PAD - 3.2, 3.2, false, true)]
        : []),
    ];
  };

  const layPath = () =>
    flowPages(
      s,
      findings,
      (part) => {
        const f = frame(part);
        return {
          x: f.x + PAD,
          y: f.y + TITLE_H + 0.05,
          w: f.w - 2 * PAD,
          h: f.h - TITLE_H - 0.05 - PAD,
        };
      },
      ctx.theme,
      ctx.measure,
    );
  let flow = layPath();
  if (flow.mode === 'list' || flow.cut.length) {
    // Not enough room next to the ratings and the fixes: give the path a slide of its own.
    const shared = { top, under, flow };
    for (const [ratingsApart, fixesUnder] of [
      [false, false],
      [true, fixesFit],
      [true, false],
    ] as const) {
      top = ratingsApart ? CONTENT_TOP : shared.top;
      under = fixesUnder;
      const next = layPath();
      const better = shared.flow.mode === 'list' ? next.mode === 'graph' : next.cut.length === 0;
      if (better) {
        if (ratingsApart && above.length) {
          add(above);
          above = [];
        }
        flow = next;
        break;
      }
      top = shared.top;
      under = shared.under;
    }
  }
  const warnings: string[] = [];
  s.steps.forEach((step, i) => {
    if (stepView(step, findings).missing) {
      warnings.push(`Step ${i + 1} points to a deleted vulnerability.`);
    }
  });
  for (const n of flow.cut) warnings.push(`Step ${n} is too long for its box. Shorten it.`);
  if (flow.mode === 'list') {
    warnings.push(
      'The branches do not fit as a diagram: the steps are listed, each saying where it leads. Shorten the steps or remove some paths to get the diagram back.',
    );
  }
  const ends = flow.endsLeftOut
    ? (
        [
          [S.start, s.start],
          [S.goal, s.goal],
        ] as const
      )
        .filter(([, text]) => text.trim())
        .map(([name, text]) => `${name}${ctx.theme.language === 'fr' ? ' :' : ':'} ${text.trim()}`)
        .join('  →  ')
    : '';
  if (!flow.pages.length) {
    // No steps: the starting position, the goal, and a sentence instead of an empty box.
    const f = frame('only');
    const h = Math.min(f.h, 1.5);
    const box = boxed('only', { left: '' }).map((e) => (e.kind === 'rect' ? { ...e, h } : e));
    const text = [...(ends ? [para(ends)] : []), para(S.noSteps)];
    add([
      ...above,
      ...box,
      textBox(
        text,
        {
          role: 'empty',
          x: f.x + PAD,
          y: f.y + TITLE_H,
          w: f.w - 2 * PAD,
          h: h - TITLE_H - 0.1,
          sizePt: ctx.pt(12),
          color: ctx.theme.colors.muted,
          ...ctx.body,
        },
        ctx.measure,
      ),
    ]);
    return bodies;
  }
  flow.pages.forEach((elements, i) => {
    const n = flow.pages.length;
    const part: FlowPart = n === 1 ? 'only' : i === 0 ? 'first' : i === n - 1 ? 'last' : 'middle';
    add(
      [
        ...(i === 0 ? above : []),
        ...boxed(part, {
          left: i ? S.continuedFrom : ends,
          ...(i < n - 1 ? { right: S.continuedOn } : {}),
        }),
        ...elements,
        ...(i === n - 1 ? fixesBand() : []),
      ],
      i === 0 ? warnings : [],
    );
  });
  let rest: TextBlock[] = under ? [] : block;
  while (rest.length) {
    const y = CONTENT_TOP + headH + 0.05;
    const text = fillWidth(ctx, rest, {
      x: MARGIN,
      y,
      w: CONTENT_W,
      h: CONTENT_BOTTOM - y,
    });
    add([fixesTitle(MARGIN, CONTENT_TOP), ...text.elements]);
    rest = text.rest;
  }
  return bodies;
}
