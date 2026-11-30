import { type Inline, parseMarkdownLite } from '../text/markdownLite';
import { LABELS, type SlideTheme } from './theme';
import { type FontSpec, type Line, type Measure, type TextRun, wrapRuns } from './wrap';

/** 16:9 widescreen, in inches (PowerPoint's default 13.333 × 7.5 in). */
export const SLIDE_W = 13.333;
export const SLIDE_H = 7.5;
const MARGIN = 0.5;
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
  /** Source paragraphs (for PPTX, which wraps text itself). */
  paragraphs: Paragraph[];
  /** Wrapped lines that fit in the box, with their indent (for SVG/PNG). */
  lines: { line: Line; indent: number; bullet: boolean }[];
  /** Number of wrapped lines that did not fit. */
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

export interface Slide {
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

/** Markdown-lite → paragraphs (each paragraph line and each bullet is one paragraph). */
export function toParagraphs(text: string): Paragraph[] {
  return parseMarkdownLite(text).flatMap((b) =>
    b.type === 'list'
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

/** Lays out paragraphs in a box. Lines that do not fit are counted, never shrunk. */
export function textBox(paragraphs: Paragraph[], o: TextOpts, measure: Measure): TextElement {
  const font: FontSpec = { family: o.family, monoFamily: o.monoFamily, sizePt: o.sizePt };
  const lineH = ptToIn(o.sizePt) * LINE_HEIGHT;
  const bulletIndent = measure('•  ', font, {});
  const all: TextElement['lines'] = [];
  for (const p of paragraphs) {
    const runs = o.bold ? p.runs.map((r) => ({ ...r, bold: true })) : p.runs;
    const indent = p.bullet ? bulletIndent : 0;
    wrapRuns(runs, o.w, font, measure, indent, indent).forEach((line, i) =>
      all.push({ line, indent, bullet: !!p.bullet && i === 0 }),
    );
  }
  const capacity = Math.max(0, Math.floor((o.h + 1e-6) / lineH));
  return {
    kind: 'text',
    ...o,
    paragraphs,
    lines: all.slice(0, capacity),
    hiddenLines: Math.max(0, all.length - capacity),
  };
}

/** Deck cover: project name, subtitle, date and finding count. */
export function buildCoverSlide(
  projectName: string,
  date: string,
  findingCount: number,
  theme: SlideTheme,
  measure: Measure,
): Slide {
  const L = LABELS[theme.language];
  const c = theme.colors;
  const heading = { family: theme.headingFont, monoFamily: theme.monoFont };
  const fonts = { family: theme.bodyFont, monoFamily: theme.monoFont };
  const w = SLIDE_W - 2 * MARGIN;
  const titlePt = Math.max(theme.minFontPt, 40);
  const subPt = Math.max(theme.minFontPt, 20);
  const smallPt = Math.max(theme.minFontPt, 14);
  const warnings: string[] = [];
  const elements: SlideElement[] = [
    { kind: 'rect', x: 0, y: 0, w: 0.25, h: SLIDE_H, fill: c.accent },
  ];
  const title = textBox(
    [{ runs: [{ text: projectName.trim() || L.untitled }] }],
    {
      role: 'cover-title',
      x: MARGIN + 0.5,
      y: 2.2,
      w: w - 0.5,
      h: ptToIn(titlePt) * LINE_HEIGHT * 2,
      sizePt: titlePt,
      color: c.text,
      bold: true,
      ...heading,
    },
    measure,
  );
  if (title.hiddenLines) warnings.push('The project name is too long for the cover. Shorten it.');
  const titleBottom = 2.2 + Math.max(1, title.lines.length) * ptToIn(titlePt) * LINE_HEIGHT;
  elements.push(title, {
    kind: 'line',
    x1: MARGIN + 0.5,
    y1: titleBottom + 0.2,
    x2: MARGIN + 3.5,
    y2: titleBottom + 0.2,
    color: c.accent,
    widthPt: 3,
  });
  elements.push(
    textBox(
      [{ runs: [{ text: L.coverSubtitle }] }],
      {
        role: 'cover-subtitle',
        x: MARGIN + 0.5,
        y: titleBottom + 0.45,
        w: w - 0.5,
        h: ptToIn(subPt) * LINE_HEIGHT,
        sizePt: subPt,
        color: c.text,
        ...heading,
      },
      measure,
    ),
    textBox(
      [{ runs: [{ text: `${date} · ${L.findingCount(findingCount)}` }] }],
      {
        role: 'cover-meta',
        x: MARGIN + 0.5,
        y: titleBottom + 0.45 + ptToIn(subPt) * LINE_HEIGHT + 0.15,
        w: w - 0.5,
        h: ptToIn(smallPt) * LINE_HEIGHT,
        sizePt: smallPt,
        color: c.muted,
        ...fonts,
      },
      measure,
    ),
    textBox(
      [{ runs: [{ text: theme.footerText }] }],
      {
        role: 'footer',
        x: MARGIN + 0.5,
        y: SLIDE_H - 0.5,
        w: 8,
        h: 0.3,
        sizePt: Math.max(theme.minFontPt, 10),
        color: c.muted,
        ...fonts,
      },
      measure,
    ),
  );
  if (theme.logo) {
    elements.push({
      kind: 'image',
      source: 'logo',
      alt: L.logo,
      ...fitImage(theme.logo.width, theme.logo.height, {
        x: SLIDE_W - MARGIN - 2.5,
        y: 0.5,
        w: 2.5,
        h: 0.9,
      }),
    });
  }
  return { width: SLIDE_W, height: SLIDE_H, background: c.background, elements, warnings };
}
