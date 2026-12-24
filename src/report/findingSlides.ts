import {
  type Finding,
  findingCvss,
  findingRef,
  findingSeverity,
  type Project,
  type Retest,
  type RetestResult,
  SEVERITY_VIEWS,
} from '../findings/model';
import type { Recommendation } from '../recommendations/model';
import {
  type EvidenceRef,
  fitImage,
  LINE_HEIGHT,
  type Paragraph,
  ptToIn,
  type SlideElement,
  textBox,
  toParagraphs,
} from '../slides/layout';
import { recommendationCells, recommendationWidths } from '../slides/table';
import { LABELS, severityColours, severityText } from '../slides/theme';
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
  table,
  TILE_H,
} from './draw';
import { type Box, blocksHeight, fillColumn, fillWidth, type TextBlock } from './flow';
import { reportRecommendationRows } from './labels';
import { formatDateRange } from './mission';
import type { SlideBody } from './sections';

/** Vulnerability slides of the report: the overview table, then each vulnerability. Pure. */

/** Screenshots shown on a vulnerability's slide. */
export const MAX_FINDING_IMAGES = 4;
/** Shown when the slide has nothing but its table. */
export const NO_TEXT_WARNING = 'This vulnerability has no description yet.';
export const NO_NOTE_WARNING = 'The retest does not say what was checked.';
export const UNRATED_WARNING = 'This vulnerability has no CVSS score yet.';

/** Width of the text column when there is evidence next to it. */
const LEFT_W = 6;
const GAP = 0.25;
/** The evidence keeps at least the space down to here, whatever the size of the table. */
const EVIDENCE_BOTTOM = 4.3;

/** The CVSS letters as shown: modified metrics replace base ones with an environmental score. */
function vectorLetters(f: Finding, environmental: boolean): { key: string; value: string }[] {
  const order = ['AV', 'AC', 'PR', 'UI', 'C', 'I', 'A', 'S'] as const;
  const env = (environmental ? f.cvssEnv : undefined) ?? {};
  const modified: Record<string, string | undefined> = {
    AV: env.MAV,
    AC: env.MAC,
    PR: env.MPR,
    UI: env.MUI,
    C: env.MC,
    I: env.MI,
    A: env.MA,
    S: env.MS,
  };
  return order.map((key) => ({ key, value: modified[key] ?? f.cvss[key] }));
}

export function severityCell(ctx: Ctx, f: Finding): Cell {
  const view = findingSeverity(f);
  const c = severityColours(ctx.theme, view);
  const text = severityText(ctx.theme.language, view);
  return { text, fill: c.bg, color: c.fg, align: 'center', bold: true };
}

export function resultColours(ctx: Ctx, result: RetestResult): { bg: string; fg: string } {
  const { Low, Medium, High } = ctx.theme.severity;
  return {
    fixed: Low,
    partial: Medium,
    'not-fixed': High,
    'not-tested': { bg: ctx.theme.colors.muted, fg: '#ffffff' },
  }[result];
}

export function resultCell(ctx: Ctx, result: RetestResult): Cell {
  const c = resultColours(ctx, result);
  return {
    text: ctx.L.retest.results[result],
    fill: c.bg,
    color: c.fg,
    align: 'center',
    bold: true,
  };
}

const retestCell = (ctx: Ctx, retest: Retest | undefined): Cell =>
  retest ? resultCell(ctx, retest.result) : { text: '–', align: 'center' };

/** The strip under the title: vector, score, severity and retest result. */
function cvssStrip(ctx: Ctx, f: Finding) {
  const L = ctx.L.vulns;
  const cvss = findingCvss(f);
  const rated = findingSeverity(f) !== 'NotRated';
  const env = cvss.kind === 'environmental';
  const hot = ctx.theme.severity.Medium;
  const letters = vectorLetters(f, env);
  const values = letters.map(({ key, value }): Cell => {
    if (!rated) return { text: '–', align: 'center' };
    const strong =
      (['C', 'I', 'A'].includes(key) && value !== 'N') || (key === 'S' && value === 'C');
    return strong
      ? { text: value, fill: hot.bg, color: hot.fg, align: 'center', bold: true }
      : { text: value, align: 'center' };
  });
  const head = [
    ...letters.map((l) => l.key),
    env ? L.envScore : L.baseScore,
    L.severity,
    ...(f.retest ? [ctx.L.retest.title] : []),
  ];
  const row: Cell[] = [
    ...values,
    { text: rated ? cvss.score.toFixed(1) : '–', align: 'center', bold: true, sizePt: 12 },
    { ...severityCell(ctx, f), sizePt: 12 },
    ...(f.retest ? [retestCell(ctx, f.retest)] : []),
  ];
  const [letterW, scoreW, sevW] = f.retest ? [0.33, 0.96, 1] : [0.42, 1.24, 1.4];
  const widths = [...Array<number>(8).fill(letterW), scoreW, sevW];
  if (f.retest) widths.push(LEFT_W - widths.reduce((a, b) => a + b, 0));
  return table(ctx, MARGIN, CONTENT_TOP, widths, [headRow(ctx, head), row], {
    sizePt: 10,
    minRowH: 0.3,
  });
}

/**
 * The vulnerability's text, in reading order. A description alone goes without a heading. The
 * retest report says what was checked: the rest is in the audit report.
 */
function textBlocks(ctx: Ctx, f: Finding, retest: boolean): TextBlock[] {
  const S = LABELS[ctx.theme.language];
  const lang = ctx.theme.language;
  // Lines are kept: a request or a script in a step must stay as the auditor wrote it.
  const list = (items: string[], mark: (i: number) => string): Paragraph[] =>
    items
      .map((t) => t.trim())
      .filter(Boolean)
      // A step that starts with a code block has its number on the line above.
      .flatMap((t, i) => toParagraphs(`${mark(i)}${t.startsWith('```') ? '\n' : ''}${t}`));
  // Short items share a line, so that the recommendations keep their place under the text.
  const compact = (items: string[]): Paragraph[] => {
    const short = items.map((t) => t.trim()).filter(Boolean);
    return short.length > 1 && short.every((t) => t.length <= 40)
      ? toParagraphs(short.join('  ·  '))
      : list(items, () => (short.length > 1 ? '- ' : ''));
  };
  const blocks: TextBlock[] = [];
  const add = (label: string, role: string, paragraphs: Paragraph[]) => {
    if (paragraphs.length) blocks.push({ label, role, paragraphs });
  };
  const addRetest = () => {
    if (!f.retest) return;
    const date = formatDateRange(f.retest.date, f.retest.date, lang);
    const note = toParagraphs(f.retest.note);
    if (date || note.length) {
      blocks.push({
        label: date ? ctx.L.retest.on(date) : ctx.L.retest.title,
        role: 'section',
        paragraphs: note.length ? note : [para(ctx.L.retest.results[f.retest.result])],
      });
    }
  };
  add(S.assets, 'section', compact(f.assets));
  if (retest) {
    addRetest();
    return blocks;
  }
  add(S.description, 'description', toParagraphs(f.description));
  add(S.impact, 'section', toParagraphs(f.impact));
  add(
    S.steps,
    'section',
    // "1. " is not a list mark here, so numbers are kept as text.
    list(f.steps, (i) => `${i + 1}. `),
  );
  const o = f.severityOverride;
  if (o?.justification.trim()) {
    const from = severityText(lang, findingCvss(f).severity);
    const change = `CVSS ${findingCvss(f).score.toFixed(1)} (${from}) → ${severityText(lang, o.severity)}`;
    const [first, ...more] = toParagraphs(o.justification);
    const lead = { text: `${change}. `, bold: true };
    add(S.overrideReason, 'section', [
      first && !first.bullet && !first.code ? { runs: [lead, ...first.runs] } : { runs: [lead] },
      ...(first?.bullet || first?.code ? [first] : []),
      ...more,
    ]);
  }
  addRetest();
  add(S.references, 'section', compact(f.references));
  const [only] = blocks;
  if (blocks.length === 1 && only?.role === 'description') delete only.label;
  return blocks;
}

/** Screenshots with their captions, from the top of `box`. */
function evidenceElements(ctx: Ctx, f: Finding, evidence: EvidenceRef[], box: Box) {
  const elements: SlideElement[] = [];
  const warnings: string[] = [];
  const shown = evidence.slice(0, MAX_FINDING_IMAGES);
  if (evidence.length > shown.length) {
    warnings.push(
      `${evidence.length - shown.length} more image(s) are not shown: ${MAX_FINDING_IMAGES} at most.`,
    );
  }
  const small = ctx.pt(9);
  const lineH = ptToIn(small) * LINE_HEIGHT;
  const captionBox = (text: string, role: string, x: number, y: number, w: number, bold = false) =>
    textBox(
      [para(text, bold)],
      {
        role,
        x,
        y,
        w,
        h: lineH * 2,
        sizePt: small,
        color: ctx.theme.colors.muted,
        align: 'center',
        ...ctx.body,
      },
      ctx.measure,
    );
  const group = f.evidenceCaption?.trim() ?? '';
  const groupH = group ? lineH * 2 + 0.08 : 0;
  const gap = 0.15;
  const captionH = (e: EvidenceRef) => (e.caption.trim() ? lineH * 2 + 0.04 : 0);
  // Images stacked or two abreast, whichever shows them larger.
  const grid = (cols: number) => {
    const rows = Math.ceil(shown.length / cols);
    const w = (box.w - (cols - 1) * gap) / cols;
    const h = (box.h - groupH - (rows - 1) * gap) / rows;
    const sizes = shown.map((e) =>
      fitImage(e.width, e.height, { x: 0, y: 0, w, h: h - captionH(e) }),
    );
    return { cols, w, sizes, area: sizes.reduce((a, s) => a + s.w * s.h, 0) };
  };
  const one = grid(1);
  const two = grid(2);
  const best = shown.length > 1 && two.area >= one.area ? two : one;
  const tooLong: number[] = [];
  let y = box.y;
  for (let i = 0; i < shown.length; i += best.cols) {
    let rowBottom = y;
    shown.slice(i, i + best.cols).forEach((e, col, row) => {
      const s = best.sizes[i + col];
      if (!s) return;
      // The last image of an odd number is centred.
      const free = row.length < best.cols ? (box.w - best.w) / 2 : col * (best.w + gap);
      const x = box.x + free;
      const caption = e.caption.trim();
      elements.push({
        kind: 'image',
        source: e.id,
        alt: caption || `${findingRef(f)} evidence ${i + col + 1}`,
        x: x + (best.w - s.w) / 2,
        y,
        w: s.w,
        h: s.h,
      });
      let bottom = y + s.h;
      if (caption) {
        const t = captionBox(caption, 'caption', x, bottom + 0.04, best.w);
        t.h = t.lines.length * lineH; // the lines it uses
        elements.push(t);
        if (t.hiddenLines) tooLong.push(i + col + 1);
        bottom = t.y + t.h;
      }
      rowBottom = Math.max(rowBottom, bottom);
    });
    y = rowBottom + gap;
  }
  let bottom = y - gap;
  if (shown.length > 2) {
    warnings.push(
      `${shown.length} images share the evidence area: they are small, and text in them may be hard to read. Crop them or use fewer.`,
    );
  }
  if (tooLong.length) {
    warnings.push(`The caption of image ${tooLong.join(', ')} is too long. Shorten it.`);
  }
  if (group && shown.length) {
    const t = captionBox(group, 'evidence-caption', box.x, bottom + 0.08, box.w, true);
    t.h = t.lines.length * lineH;
    elements.push(t);
    if (t.hiddenLines) warnings.push('The caption for all the evidence is too long. Shorten it.');
    bottom = t.y + t.h;
  }
  return { elements, warnings, bottom };
}

/**
 * One vulnerability: as many slides as its text and its recommendations need. With `retest`,
 * only what the retest adds: its result, what was checked and the screenshots taken then.
 */
export function findingSlides(
  ctx: Ctx,
  finding: Finding,
  allEvidence: EvidenceRef[],
  recs: Recommendation[],
  project: Project,
  retest = false,
): SlideBody[] {
  const { evidenceCaption, ...bare } = finding;
  const f: Finding = retest || !evidenceCaption ? bare : { ...bare, evidenceCaption };
  const evidence = allEvidence.filter((e) => !!e.retest === retest);
  const L = ctx.L.vulns;
  const title = `${findingRef(f)} – ${f.title.trim() || LABELS[ctx.theme.language].untitled}`;
  const strip = cvssStrip(ctx, f);
  const top = strip.bottom + 0.2;
  let blocks = textBlocks(ctx, f, retest);

  const widths = recommendationWidths(CONTENT_W);
  const head = [headRow(ctx, [L.reference, L.category, L.recommendation, L.description])];
  let rows = recommendationCells(reportRecommendationRows(f.id, recs, project, ctx.theme.language));
  const tableH = rows.length ? table(ctx, MARGIN, 0, widths, [...head, ...rows]).bottom : 0;

  const warnings: string[] = [];
  if (findingSeverity(f) === 'NotRated') warnings.push(UNRATED_WARNING);
  if (retest) {
    if (!f.retest?.note.trim()) warnings.push(NO_NOTE_WARNING);
  } else if (!f.description.trim()) warnings.push(NO_TEXT_WARNING);

  const bodies: SlideBody[] = [];
  /** Adds a slide whose text ends at `bottom`: the table goes right under it when there is room. */
  const finish = (elements: SlideElement[], bottom: number, fresh: boolean) => {
    if (!blocks.length && rows.length) {
      const y = fresh ? bottom : bottom + GAP;
      const t = fitTable(ctx, MARGIN, y, widths, head, rows, { split: fresh });
      if (t.table) elements.push(...t.table.elements);
      rows = t.rest;
    }
    bodies.push({ title, elements, warnings: bodies.length ? [] : warnings });
  };

  // First slide: the strip, the text on the left and the evidence on the right.
  const first = [...strip.elements];
  let bottom: number;
  if (evidence.length) {
    const textEnd = top + blocksHeight(ctx, blocks, LEFT_W);
    const bodyBottom = Math.min(
      CONTENT_BOTTOM,
      Math.max(
        EVIDENCE_BOTTOM,
        textEnd,
        rows.length ? CONTENT_BOTTOM - tableH - GAP : CONTENT_BOTTOM,
      ),
    );
    const text = fillColumn(ctx, blocks, { x: MARGIN, y: top, w: LEFT_W, h: bodyBottom - top });
    const x = MARGIN + LEFT_W + 0.3;
    const images = evidenceElements(ctx, f, evidence, {
      x,
      y: CONTENT_TOP,
      w: MARGIN + CONTENT_W - x,
      h: bodyBottom - CONTENT_TOP,
    });
    first.push(...text.elements, ...images.elements);
    warnings.push(...images.warnings);
    blocks = text.rest;
    bottom = Math.max(text.bottom, images.bottom, strip.bottom);
  } else {
    const box = { x: MARGIN, y: top, w: CONTENT_W, h: CONTENT_BOTTOM - top };
    const text = fillWidth(ctx, blocks, box);
    first.push(...text.elements);
    blocks = text.rest;
    bottom = Math.max(strip.bottom, text.bottom);
  }
  finish(first, bottom, false);
  while (blocks.length || rows.length) {
    const box = { x: MARGIN, y: CONTENT_TOP, w: CONTENT_W, h: CONTENT_BOTTOM - CONTENT_TOP };
    const text = fillWidth(ctx, blocks, box);
    blocks = text.rest;
    finish(text.elements, text.bottom, !text.elements.length);
  }
  return bodies;
}

/** Every vulnerability of the report in one table, with the number of each severity on top. */
export function findingsOverview(ctx: Ctx, findings: Finding[]): SlideBody[] {
  if (!findings.length) return [];
  const L = ctx.L.vulns;
  const views = SEVERITY_VIEWS.filter(
    (v) => v !== 'NotRated' || findings.some((f) => findingSeverity(f) === v),
  );
  const elements = countTiles(
    ctx,
    views.map((v) => ({
      label: severityText(ctx.theme.language, v),
      count: findings.filter((f) => findingSeverity(f) === v).length,
      ...severityColours(ctx.theme, v),
    })),
  );
  const retested = findings.some((f) => f.retest);
  const widths = [1.6, CONTENT_W - 1.6 - 1.4 - 1.2 - (retested ? 2 : 0), 1.4, 1.2];
  if (retested) widths.push(2);
  const head = [
    headRow(ctx, [
      L.reference,
      L.vulnerability,
      L.severity,
      L.score,
      ...(retested ? [ctx.L.retest.title] : []),
    ]),
  ];
  let rows = findings.map((f): Cell[] => [
    { text: findingRef(f), align: 'center', bold: true },
    { text: f.title.trim() || LABELS[ctx.theme.language].untitled },
    severityCell(ctx, f),
    {
      text: findingSeverity(f) === 'NotRated' ? '–' : findingCvss(f).score.toFixed(1),
      align: 'center',
    },
    ...(retested ? [retestCell(ctx, f.retest)] : []),
  ]);
  const bodies: SlideBody[] = [];
  while (rows.length) {
    const y = bodies.length ? CONTENT_TOP : CONTENT_TOP + TILE_H + 0.25;
    const t = fitTable(ctx, MARGIN, y, widths, head, rows, { split: true });
    bodies.push({
      title: L.overview,
      elements: [...(bodies.length ? [] : elements), ...(t.table?.elements ?? [])],
      warnings: [],
    });
    rows = t.rest;
  }
  return bodies;
}
