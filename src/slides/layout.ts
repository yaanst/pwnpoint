import { type Inline, parseMarkdownLite } from '../text/markdownLite';
import { type FontSpec, type Line, type Measure, type TextRun, wrapRuns } from './wrap';

/** 16:9 widescreen, in inches (PowerPoint's default 13.333 × 7.5 in). */
export const SLIDE_W = 13.333;
export const SLIDE_H = 7.5;
export const LINE_HEIGHT = 1.25;
export const ptToIn = (pt: number) => pt / 72;

/** Arrowhead triangle (inches) at the end of a line, and where the shaft should stop. */
export function arrowHead(e: LineElement) {
  const len = Math.max(0.09, (e.widthPt / 72) * 4);
  const dx = e.x2 - e.x1;
  const dy = e.y2 - e.y1;
  const d = Math.hypot(dx, dy) || 1;
  const ux = dx / d;
  const uy = dy / d;
  const baseX = e.x2 - ux * len;
  const baseY = e.y2 - uy * len;
  const half = len * 0.55;
  return {
    baseX,
    baseY,
    points: [
      [e.x2, e.y2],
      [baseX - uy * half, baseY + ux * half],
      [baseX + uy * half, baseY - ux * half],
    ] as [number, number][],
  };
}

export interface Paragraph {
  runs: TextRun[];
  bullet?: boolean;
  /** Indented like a bullet's text, without the mark (the rest of a split bullet). */
  indent?: boolean;
  /** A line of a code block: its spaces are kept, and it takes a line even when empty. */
  code?: boolean;
}

type Align = 'left' | 'right' | 'center';
type VAlign = 'top' | 'middle';

export interface TextElement {
  kind: 'text';
  role: string;
  x: number;
  y: number;
  w: number;
  h: number;
  family: string;
  monoFamily: string;
  sizePt: number;
  color: string;
  bold?: boolean;
  align?: Align;
  valign?: VAlign;
  /** The text shown, as paragraphs (for PPTX, which wraps text itself). Same text as `lines`. */
  paragraphs: Paragraph[];
  /** Wrapped lines, with their indent (for SVG/PNG). */
  lines: { line: Line; indent: number; bullet: boolean }[];
  /** Number of wrapped lines cut because they did not fit. */
  hiddenLines: number;
}

export interface RectElement {
  kind: 'rect';
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  radius?: number;
  /** Optional outline. */
  stroke?: string;
  strokePt?: number;
  dashed?: boolean;
}

export interface ImageElement {
  kind: 'image';
  /** Evidence id, or 'logo'. */
  source: string;
  /** Alternative text (PPTX description, accessibility). */
  alt: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LineElement {
  kind: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  widthPt: number;
  /** Draws an arrowhead at (x2, y2). */
  arrowEnd?: boolean;
}

export type SlideElement = TextElement | RectElement | ImageElement | LineElement;

/** What a slide of the report is about. */
export interface SlideSource {
  kind:
    | 'finding'
    | 'scenario'
    | 'plan'
    | 'cover'
    | 'agenda'
    | 'details'
    | 'summary'
    | 'overview'
    | 'retest'
    | 'appendix'
    | 'closing';
  /** The vulnerability or scenario shown. */
  id?: string;
}

export interface Slide {
  /** The slide's name, e.g. "VLN.01 – SQL injection (2/3)". */
  title?: string;
  /** Report section it belongs to (none: cover, closing). */
  section?: string;
  source?: SlideSource;
  width: number;
  height: number;
  background: string;
  elements: SlideElement[];
  /** Human-readable problems (overflow), shown next to the preview. */
  warnings: string[];
}

export interface EvidenceRef {
  id: string;
  width: number;
  height: number;
  caption: string;
  /** Taken at the retest: in the retest report only. */
  retest?: boolean;
}

function inlineRuns(nodes: Inline[], bold = false): TextRun[] {
  return nodes.flatMap((n): TextRun[] =>
    n.type === 'bold'
      ? inlineRuns(n.children, true)
      : n.type === 'code'
        ? [{ text: n.text, mono: true, bold }]
        : [{ text: n.text, bold }],
  );
}

/** Markdown-lite → paragraphs (each line of a paragraph or of code, and each bullet, is one). */
export function toParagraphs(text: string): Paragraph[] {
  return parseMarkdownLite(text).flatMap((b): Paragraph[] =>
    b.type === 'code'
      ? b.lines.map((l) => ({
          runs: [{ text: l.trimEnd().replace(/\t/g, '    '), mono: true }],
          code: true,
        }))
      : b.type === 'list'
        ? b.items.map((item) => ({ runs: inlineRuns(item), bullet: true }))
        : b.lines.map((line) => ({ runs: inlineRuns(line) })),
  );
}

/** Fits a w×h image inside a box, centred, keeping its ratio. */
export function fitImage(
  iw: number,
  ih: number,
  box: { x: number; y: number; w: number; h: number },
) {
  const scale = Math.min(box.w / iw, box.h / ih);
  const w = iw * scale;
  const h = ih * scale;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

interface TextOpts {
  role: string;
  x: number;
  y: number;
  w: number;
  h: number;
  sizePt: number;
  color: string;
  family: string;
  monoFamily: string;
  bold?: boolean;
  align?: Align;
  valign?: VAlign;
}

/** Runs on one line of text each: line breaks inside a run become spaces. */
const flat = (runs: TextRun[]): TextRun[] =>
  runs.map((r) =>
    /[\n\t]/.test(r.text) ? { ...r, text: r.text.replace(/\s*[\n\t]\s*/g, ' ') } : r,
  );
const hasText = (p: Paragraph) => p.code || p.runs.some((r) => r.text.trim());
/** The mark's width: bullet text is indented by it. */
const bulletWidth = (font: FontSpec, measure: Measure) => measure('•  ', font, {});

type Wrapped = TextElement['lines'];
/** Wrapping is tried several times to balance columns: remember it while the paragraph lives. */
const wrapped = new WeakMap<Paragraph, { measure: Measure; byFont: Map<string, Wrapped> }>();

/** One paragraph wrapped to `width` inches. */
function wrapParagraph(p: Paragraph, width: number, font: FontSpec, measure: Measure): Wrapped {
  let cache = wrapped.get(p);
  if (cache?.measure !== measure) wrapped.set(p, (cache = { measure, byFont: new Map() }));
  const key = `${width}|${font.sizePt}|${font.family}|${font.monoFamily}`;
  const hit = cache.byFont.get(key);
  if (hit) return hit;
  const indent = p.bullet || p.indent ? bulletWidth(font, measure) : 0;
  const text = wrapRuns(p.runs, width, font, measure, indent, indent, p.code);
  // An empty line of code separates, e.g. the headers of a request from its body.
  if (p.code && !text.length) text.push([{ text: '', mono: true }]);
  const lines = text.map((line, i) => ({
    line,
    indent,
    bullet: !!p.bullet && i === 0,
  }));
  cache.byFont.set(key, lines);
  return lines;
}

/** Number of lines paragraphs take at that width. */
export const countLines = (ps: Paragraph[], width: number, font: FontSpec, measure: Measure) =>
  ps.reduce((n, p) => n + wrapParagraph(p, width, font, measure).length, 0);

/** A paragraph cut after `n` of its wrapped lines: the start and the rest. */
function cutParagraph(p: Paragraph, all: Wrapped, n: number): [Paragraph, Paragraph] {
  // Wrapping only drops spaces, so counting the other characters finds the cut in the source.
  const solid = (t: string) => t.replace(/\s+/g, '').length;
  let left = all
    .slice(0, n)
    .reduce((sum, l) => sum + l.line.reduce((a, r) => a + solid(r.text), 0), 0);
  const first: TextRun[] = [];
  const rest: TextRun[] = [];
  for (const run of p.runs) {
    if (left <= 0) {
      rest.push(run);
      continue;
    }
    let i = 0;
    while (i < run.text.length && left > 0) if (!/\s/.test(run.text[i++] ?? '')) left--;
    first.push({ ...run, text: run.text.slice(0, i) });
    if (i < run.text.length) rest.push({ ...run, text: run.text.slice(i) });
  }
  const [head] = rest;
  if (head) rest[0] = { ...head, text: head.text.replace(/^\s+/, '') };
  return [
    { ...p, runs: first },
    {
      runs: rest,
      ...(p.bullet || p.indent ? { indent: true } : {}),
      ...(p.code ? { code: true } : {}),
    },
  ];
}

/**
 * Paragraphs split so that the first part takes at most `max` lines. Whole paragraphs are kept
 * together when only a line or two would be separated, unless `force` (nothing else fits).
 */
export function splitParagraphs(
  paragraphs: Paragraph[],
  max: number,
  width: number,
  font: FontSpec,
  measure: Measure,
  force = false,
): { first: Paragraph[]; rest: Paragraph[]; lines: number } {
  const first: Paragraph[] = [];
  let used = 0;
  for (let i = 0; i < paragraphs.length; i++) {
    const p = paragraphs[i];
    if (!p) continue;
    const all = wrapParagraph(p, width, font, measure);
    const room = max - used;
    if (all.length <= room) {
      first.push(p);
      used += all.length;
      continue;
    }
    const tail = paragraphs.slice(i + 1);
    if (room > 0 && ((room >= 2 && all.length - room >= 2) || (force && !first.length))) {
      const [a, b] = cutParagraph(p, all, room);
      return { first: [...first, a], rest: [b, ...tail], lines: used + room };
    }
    return { first, rest: [p, ...tail], lines: used };
  }
  return { first, rest: [], lines: used };
}

/** Paragraphs shortened to `max` lines, ending with "…". */
function clip(ps: Paragraph[], max: number, width: number, font: FontSpec, measure: Measure) {
  const { first } = splitParagraphs(ps, max, width, font, measure, true);
  // The last paragraph is whole or cut at a line end: make room for the mark if needed.
  const last = first.pop();
  if (!last) return [];
  let runs = last.runs.map((r) => ({ ...r }));
  const above = countLines(first, width, font, measure);
  for (;;) {
    const end = runs.at(-1);
    if (!end) return first;
    const p = { ...last, runs: [...runs.slice(0, -1), { ...end, text: `${end.text}…` }] };
    if (above + wrapParagraph(p, width, font, measure).length <= max) return [...first, p];
    end.text = end.text.slice(0, -1).trimEnd();
    if (!end.text) runs = runs.slice(0, -1);
  }
}

/**
 * Lays out paragraphs in a box. Text that does not fit is cut with "…" and counted in
 * `hiddenLines`, never shrunk: every output (preview, PNG, .pptx) shows the same text.
 */
export function textBox(paragraphs: Paragraph[], o: TextOpts, measure: Measure): TextElement {
  const font: FontSpec = { family: o.family, monoFamily: o.monoFamily, sizePt: o.sizePt };
  const lineH = ptToIn(o.sizePt) * LINE_HEIGHT;
  let ps = paragraphs.filter(hasText).map((p) => ({
    ...p,
    runs: flat(o.bold ? p.runs.map((r) => ({ ...r, bold: true })) : p.runs),
  }));
  const wrap = () => ps.flatMap((p) => wrapParagraph(p, o.w, font, measure));
  let lines = wrap();
  const capacity = Math.max(0, Math.floor((o.h + 1e-6) / lineH));
  const hiddenLines = Math.max(0, lines.length - capacity);
  if (hiddenLines) {
    ps = clip(ps, capacity, o.w, font, measure);
    lines = wrap();
  }
  return { kind: 'text', ...o, paragraphs: ps, lines, hiddenLines };
}
