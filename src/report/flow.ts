import {
  countLines,
  LINE_HEIGHT,
  type Paragraph,
  ptToIn,
  type SlideElement,
  splitParagraphs,
  textBox,
} from '../slides/layout';
import type { Ctx } from './draw';

/** Text blocks flowing down columns and over slides, so nothing is cut. Pure: no DOM. */

export interface TextBlock {
  /** Heading above the text (none: text only). */
  label?: string;
  role: string;
  paragraphs: Paragraph[];
  /** Part of it is already on an earlier slide: the heading says so. */
  started?: boolean;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Filled {
  elements: SlideElement[];
  /** Blocks (or their end) that did not fit. */
  rest: TextBlock[];
  /** Bottom edge of the text placed. */
  bottom: number;
}

export const BODY_PT = 11;
const GAP = 0.13;
export const COLUMN_GAP = 0.4;
/** A short block, or code, is not cut over two columns while there is room: it stays in one piece. */
const WIDE_LINES = 6;

const bodyFont = (ctx: Ctx) => ({ ...ctx.body, sizePt: ctx.pt(BODY_PT) });
export const bodyLine = (ctx: Ctx) => ptToIn(ctx.pt(BODY_PT)) * LINE_HEIGHT;

/** Height the blocks need in one column. */
export function blocksHeight(ctx: Ctx, blocks: TextBlock[], w: number): number {
  const lines = blocks.reduce(
    (n, b) => n + (b.label ? 1 : 0) + countLines(b.paragraphs, w, bodyFont(ctx), ctx.measure),
    0,
  );
  return lines * bodyLine(ctx) + Math.max(0, blocks.length - 1) * GAP;
}

/**
 * Fills one column from the top. With `force`, always takes at least a line. With `whole`, a short
 * block or one with code is never cut: it waits for the next column.
 */
export function fillColumn(
  ctx: Ctx,
  blocks: TextBlock[],
  box: Box,
  force = false,
  whole = false,
): Filled {
  const lineH = bodyLine(ctx);
  const elements: SlideElement[] = [];
  let y = box.y;
  let bottom = box.y;
  const at = (role: string, paragraphs: Paragraph[], lines: number, color: string) =>
    elements.push(
      textBox(
        paragraphs,
        { role, x: box.x, y, w: box.w, h: lines * lineH, color, ...bodyFont(ctx) },
        ctx.measure,
      ),
    );
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b) continue;
    const headed = b.label ? 1 : 0;
    const room = Math.floor((box.y + box.h - y + 1e-6) / lineH) - headed;
    const cut = splitParagraphs(
      b.paragraphs,
      Math.max(0, room),
      box.w,
      bodyFont(ctx),
      ctx.measure,
      force && !elements.length,
    );
    const inOnePiece = () =>
      b.paragraphs.some((p) => p.code) ||
      countLines(b.paragraphs, box.w, bodyFont(ctx), ctx.measure) <= WIDE_LINES;
    // A heading never stays alone at the bottom.
    if (
      room < 0 ||
      (b.paragraphs.length && !cut.first.length) ||
      (whole && cut.rest.length && inOnePiece())
    ) {
      return { elements, rest: blocks.slice(i), bottom };
    }
    if (b.label) {
      const label = b.started ? `${b.label} ${ctx.L.vulns.continued}` : b.label;
      at('heading', [{ runs: [{ text: label, bold: true }] }], 1, ctx.style.primary);
      y += lineH;
    }
    if (cut.lines) at(b.role, cut.first, cut.lines, ctx.theme.colors.text);
    y += cut.lines * lineH;
    bottom = y;
    y += GAP;
    if (cut.rest.length) {
      const rest = { ...b, paragraphs: cut.rest, started: true };
      return { elements, rest: [rest, ...blocks.slice(i + 1)], bottom };
    }
  }
  return { elements, rest: [], bottom };
}

/** Fills the whole width: a short block in one column, otherwise two columns of similar height. */
export function fillWidth(ctx: Ctx, blocks: TextBlock[], box: Box): Filled {
  if (!blocks.length) return { elements: [], rest: [], bottom: box.y };
  const [only] = blocks;
  if (blocks.length === 1 && only) {
    const lines = countLines(only.paragraphs, box.w, bodyFont(ctx), ctx.measure);
    if (lines <= WIDE_LINES) {
      const one = fillColumn(ctx, blocks, box);
      if (!one.rest.length) return one;
    }
  }
  const w = (box.w - COLUMN_GAP) / 2;
  const two = (h: number, whole: boolean): Filled => {
    const a = fillColumn(ctx, blocks, { ...box, w, h }, h === box.h && !whole, whole);
    const right = { ...box, x: box.x + w + COLUMN_GAP, w, h };
    // The right column goes on with the same block: its heading is not repeated.
    const [next, ...others] = a.rest;
    const goesOn = next?.started && !blocks.includes(next);
    const { label, ...bare } = next ?? { role: '', paragraphs: [] };
    const b = fillColumn(
      ctx,
      goesOn ? [bare, ...others] : a.rest,
      right,
      h === box.h && !whole,
      whole,
    );
    const [left] = b.rest;
    const rest =
      goesOn && left && left.label === undefined && label !== undefined
        ? [{ ...left, label }, ...b.rest.slice(1)]
        : b.rest;
    return {
      elements: [...a.elements, ...b.elements],
      rest,
      bottom: Math.max(a.bottom, b.bottom),
    };
  };
  let whole = true;
  let best = two(box.h, whole);
  if (best.rest.length) {
    whole = false;
    best = two(box.h, whole);
  }
  if (best.rest.length) return best;
  // Shortest height that holds everything, so that both columns end at about the same level.
  let low = blocksHeight(ctx, blocks, w) / 2;
  let high = box.h;
  while (high - low > bodyLine(ctx) / 2) {
    const mid = (low + high) / 2;
    const t = two(mid, whole);
    if (t.rest.length) low = mid;
    else {
      best = t;
      high = mid;
    }
  }
  return best;
}
