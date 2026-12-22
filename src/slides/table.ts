import type { RecommendationRow } from '../recommendations/model';
import {
  countLines,
  LINE_HEIGHT,
  type Paragraph,
  ptToIn,
  type SlideElement,
  splitParagraphs,
  textBox,
  toParagraphs,
} from './layout';
import type { Measure } from './wrap';

/** Tables drawn with slide elements (filled rects + text boxes). Pure: no DOM. */

export interface Cell {
  text: string | Paragraph[];
  fill?: string;
  color?: string;
  bold?: boolean;
  align?: 'left' | 'center' | 'right';
  /** Default: middle. */
  valign?: 'top' | 'middle';
  sizePt?: number;
  colSpan?: number;
  rowSpan?: number;
}

export interface TableStyle {
  measure: Measure;
  family: string;
  monoFamily: string;
  /** Text never goes below this size. */
  minFontPt: number;
  /** Default cell fill and text colour. */
  fill: string;
  color: string;
  /** Default colour of the lines between cells: the slide's background. */
  grid?: string;
}

export interface TableOpts {
  sizePt?: number;
  minRowH?: number;
  /** Rows ending below this edge set `overflow`. */
  maxBottom: number;
  grid?: string;
}

export interface TableResult {
  elements: SlideElement[];
  /** Bottom edge of the table, in inches. */
  bottom: number;
  /** Rows of the table that end below `maxBottom`. */
  overflow: boolean;
}

const PAD_X = 0.08;
const PAD_Y = 0.05;

const para = (text: string, bold = false): Paragraph => ({ runs: [{ text, bold }] });

const bolder = (ps: Paragraph[]): Paragraph[] =>
  ps.map((p) => ({ ...p, runs: p.runs.map((r) => ({ ...r, bold: true })) }));
const paragraphs = (cell: Cell): Paragraph[] =>
  typeof cell.text === 'string' ? cell.text.split('\n').map((t) => para(t, cell.bold)) : cell.text;

/**
 * A table of filled cells with white grid lines. Row heights follow the wrapped text (cells
 * spanning rows only grow the last row they cover). Cells list the slots left to right,
 * skipping slots covered by a cell spanning from above.
 */
export function drawTable(
  st: TableStyle,
  x: number,
  y: number,
  widths: number[],
  rows: Cell[][],
  opts: TableOpts,
): TableResult {
  const pt = (s: number) => Math.max(st.minFontPt, s);
  const size = pt(opts.sizePt ?? 11);
  const minRowH = opts.minRowH ?? 0.3;
  const grid = opts.grid ?? st.grid ?? '#ffffff';
  const fonts = { family: st.family, monoFamily: st.monoFamily };
  // Place every cell in the grid.
  const taken = rows.map(() => widths.map(() => false));
  const placed: { cell: Cell; r: number; c: number; rs: number; cs: number }[] = [];
  rows.forEach((row, r) => {
    let c = 0;
    for (const cell of row) {
      while (c < widths.length && taken[r]?.[c]) c++;
      if (c >= widths.length) break;
      const cs = Math.min(cell.colSpan ?? 1, widths.length - c);
      const rs = Math.min(cell.rowSpan ?? 1, rows.length - r);
      for (let i = r; i < r + rs; i++) {
        for (let j = c; j < c + cs; j++) {
          const line = taken[i];
          if (line) line[j] = true;
        }
      }
      placed.push({ cell, r, c, rs, cs });
      c += cs;
    }
  });
  const xs = widths.reduce<number[]>((acc, w) => [...acc, (acc.at(-1) ?? x) + w], [x]);
  const width = (c: number, cs: number) => (xs[c + cs] ?? 0) - (xs[c] ?? 0);
  const sizeOf = (cell: Cell) => (cell.sizePt ? pt(cell.sizePt) : size);
  const needed = (p: (typeof placed)[number]) => {
    const s = sizeOf(p.cell);
    const lines = countLines(
      p.cell.bold ? bolder(paragraphs(p.cell)) : paragraphs(p.cell),
      width(p.c, p.cs) - 2 * PAD_X,
      { ...fonts, sizePt: s },
      st.measure,
    );
    return Math.max(1, lines) * ptToIn(s) * LINE_HEIGHT + 2 * PAD_Y;
  };
  const heights = rows.map(() => minRowH);
  for (const p of placed.filter((q) => q.rs === 1)) {
    heights[p.r] = Math.max(heights[p.r] ?? minRowH, needed(p));
  }
  for (const p of placed.filter((q) => q.rs > 1)) {
    const have = heights.slice(p.r, p.r + p.rs).reduce((a, b) => a + b, 0);
    const want = needed(p);
    const last = p.r + p.rs - 1;
    if (want > have) heights[last] = (heights[last] ?? minRowH) + want - have;
  }
  const ys = heights.reduce<number[]>((acc, h) => [...acc, (acc.at(-1) ?? y) + h], [y]);
  const elements: SlideElement[] = [];
  for (const p of placed) {
    const cx = xs[p.c] ?? x;
    const cy = ys[p.r] ?? y;
    const w = width(p.c, p.cs);
    const h = (ys[p.r + p.rs] ?? cy) - cy;
    elements.push({
      kind: 'rect',
      x: cx,
      y: cy,
      w,
      h,
      fill: p.cell.fill ?? st.fill,
      stroke: grid,
      strokePt: 1,
    });
    elements.push(
      textBox(
        paragraphs(p.cell),
        {
          role: 'cell',
          x: cx + PAD_X,
          y: cy + PAD_Y,
          w: w - 2 * PAD_X,
          h: h - 2 * PAD_Y,
          sizePt: sizeOf(p.cell),
          color: p.cell.color ?? st.color,
          bold: !!p.cell.bold,
          align: p.cell.align ?? 'left',
          valign: p.cell.valign ?? 'middle',
          ...fonts,
        },
        st.measure,
      ),
    );
  }
  const bottom = ys.at(-1) ?? y;
  return { elements, bottom, overflow: bottom > opts.maxBottom + 1e-6 };
}

/** Cuts a row in two so that the first part is at most `h` inches high. */
function splitRow(st: TableStyle, widths: number[], row: Cell[], h: number, sizePt: number) {
  const first: Cell[] = [];
  const rest: Cell[] = [];
  let c = 0;
  row.forEach((cell, i) => {
    const span = cell.colSpan ?? 1;
    const w = widths.slice(c, c + span).reduce((a, b) => a + b, 0) - 2 * PAD_X;
    c += span;
    const s = Math.max(st.minFontPt, cell.sizePt ?? sizePt);
    const max = Math.max(1, Math.floor((h - 2 * PAD_Y + 1e-6) / (ptToIn(s) * LINE_HEIGHT)));
    const font = { family: st.family, monoFamily: st.monoFamily, sizePt: s };
    const ps = cell.bold ? bolder(paragraphs(cell)) : paragraphs(cell);
    const cut = splitParagraphs(ps, max, w, font, st.measure, true);
    first.push({ ...cell, text: cut.first });
    // The first cell names the row: it is repeated.
    rest.push({ ...cell, text: cut.rest.length ? cut.rest : i === 0 ? cell.text : '' });
  });
  return { first, rest };
}

/**
 * As many body rows as fit under the header rows, and the rows left for the next slide. With
 * `split`, a row taller than the space is cut, so that a fresh slide always takes something;
 * without it, `table` is null when not even one row fits.
 */
export function takeRows(
  st: TableStyle,
  x: number,
  y: number,
  widths: number[],
  head: Cell[][],
  rows: Cell[][],
  opts: TableOpts & { split: boolean },
): { table: TableResult | null; rest: Cell[][] } {
  const draw = (body: Cell[][]) => drawTable(st, x, y, widths, [...head, ...body], opts);
  if (!rows.length) return { table: null, rest: [] };
  let taken = 0;
  let table: TableResult | null = null;
  while (taken < rows.length) {
    const next = draw(rows.slice(0, taken + 1));
    if (next.overflow) break;
    table = next;
    taken++;
  }
  const [row] = rows;
  if (table || !opts.split || !row) return { table, rest: rows.slice(taken) };
  const room = opts.maxBottom - drawTable(st, x, y, widths, head, opts).bottom;
  const cut = splitRow(st, widths, row, room, opts.sizePt ?? 11);
  return { table: draw([cut.first]), rest: [cut.rest, ...rows.slice(1)] };
}

/** Markdown-lite text → paragraphs, bullets written with "• " (table cells have no indent). */
export function cellParagraphs(text: string): Paragraph[] {
  const ps = toParagraphs(text);
  if (!ps.length) return [para('—')];
  return ps.map((p) => (p.bullet ? { runs: [{ text: '•  ' }, ...p.runs] } : p));
}

/** Column widths (inches) of a recommendations table `width` wide. */
export const recommendationWidths = (width: number) => [1.6, 1.8, 3.1, width - 6.5];

/** Body rows of a finding's recommendations table: reference, category, title, description. */
export const recommendationCells = (rows: RecommendationRow[]): Cell[][] =>
  rows.map((r) => [
    { text: r.ref, align: 'center' },
    { text: r.category, align: 'center' },
    { text: r.title || '—' },
    { text: cellParagraphs(r.description), sizePt: 10 },
  ]);
