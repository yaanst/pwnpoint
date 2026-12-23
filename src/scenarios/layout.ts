import type { Finding } from '../findings/model';
import { LINE_HEIGHT, ptToIn, type SlideElement, textBox } from '../slides/layout';
import {
  DEFAULT_REPORT_STYLE,
  LABELS,
  severityColours,
  severityText,
  type SlideTheme,
} from '../slides/theme';
import { type FontSpec, type Measure, type TextRun, wrapRuns } from '../slides/wrap';
import { columns, isLinear, successors } from './graph';
import { type Scenario, stepView } from './model';

/**
 * The attack path of a scenario as step boxes and arrows, in areas given by the caller (the
 * report's scenario slides): a snake for a chain, over as many slides as needed; columns for
 * branching paths, or numbered steps when the branches do not fit. Pure: no DOM.
 */

/** Largest font size of step titles. Reduced to fit, never below the theme minimum. */
export const STEP_FONT_PT = 14;

const MAX_COLS = 6;
const PREFERRED_COLS = 5;
const GAP_X = 0.45;
const GAP_Y = 0.35;
const PAD = 0.1;
const STRIP = 0.08;
const MIN_NODE_W = 1.6;
const MAX_NODE_W = 3;
const MIN_NODE_H = 0.6;
/** Boxes get some air when there is room for it. */
const AIR = 0.3;
const GRAPH_GAP_X = 0.5;
const GRAPH_GAP_Y = 0.25;
const GRAPH_MIN_NODE_W = 1.45;

export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface FlowFit {
  cols: number;
  rows: number;
  nodeW: number;
  nodeH: number;
  sizePt: number;
}

/** A box of the flow: a step, or one of its two ends (starting position, goal). */
interface FlowNode {
  kind: 'step' | 'start' | 'goal';
  tag: TextRun[];
  title: TextRun[];
  gains: TextRun[];
  strip: string;
  missing: boolean;
  breaker: boolean;
}

/** Linear blend of two #rrggbb colours (t = 0 → a, 1 → b). */
export function mix(a: string, b: string, t: number): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return (
    '#' +
    [0, 1, 2]
      .map((i) =>
        Math.round(ch(a, i) * (1 - t) + ch(b, i) * t)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

const sizesFor = (sizePt: number, minPt: number) => ({
  title: Math.max(minPt, sizePt),
  small: Math.max(minPt, sizePt - 2),
});

function stepNodes(
  scenario: Scenario,
  findings: Map<string, Finding>,
  theme: SlideTheme,
): FlowNode[] {
  const L = LABELS[theme.language];
  return scenario.steps.map((step, i) => {
    const v = stepView(step, findings);
    const parts: string[] = [`${i + 1}.`];
    if (v.missing) parts.push(L.scenario.missing);
    else if (step.kind === 'finding') {
      parts.push(v.severity ? `${v.tag} · ${severityText(theme.language, v.severity)}` : v.tag);
    } else parts.push(v.tag ? `${L.scenario.technique} · ${v.tag}` : L.scenario.technique);
    const tag: TextRun[] = [{ text: parts.join(' '), bold: true }];
    if (step.chainBreaker) tag.push({ text: ` · ${L.scenario.chainBreaker}`, bold: true });
    const title = v.missing ? '' : v.title || (step.kind === 'finding' ? L.untitled : '…');
    const gains = step.gains.trim();
    return {
      kind: 'step',
      tag,
      title: title ? [{ text: title, bold: true }] : [],
      gains: gains ? [{ text: `→ ${gains}` }] : [],
      strip:
        !v.missing && step.kind === 'finding' && v.severity
          ? severityColours(theme, v.severity).bg
          : theme.colors.muted,
      missing: v.missing,
      breaker: step.chainBreaker,
    };
  });
}

/** The starting position or the goal as a box, or null when it is not filled in. */
function endNode(kind: 'start' | 'goal', text: string, theme: SlideTheme): FlowNode | null {
  if (!text.trim()) return null;
  const S = LABELS[theme.language].scenario;
  return {
    kind,
    tag: [{ text: S[kind], bold: true }],
    title: [{ text: text.trim() }],
    gains: [],
    strip: theme.colors.muted,
    missing: false,
    breaker: false,
  };
}

/** Height of one node for a given width and font size (inches). */
function nodeHeight(
  t: FlowNode,
  nodeW: number,
  sizePt: number,
  theme: SlideTheme,
  measure: Measure,
): number {
  const s = sizesFor(sizePt, theme.minFontPt);
  const innerW = nodeW - STRIP - 2 * PAD;
  const font = (pt: number): FontSpec => ({
    family: theme.bodyFont,
    monoFamily: theme.monoFont,
    sizePt: pt,
  });
  const lines = (runs: TextRun[], pt: number) =>
    runs.length ? wrapRuns(runs, innerW, font(pt), measure).length : 0;
  const lh = (pt: number) => ptToIn(pt) * LINE_HEIGHT;
  const h =
    2 * PAD +
    lines(t.tag, s.small) * lh(s.small) +
    lines(t.title, s.title) * lh(s.title) +
    lines(t.gains, s.small) * lh(s.small);
  return Math.max(MIN_NODE_H, h);
}

/** Width of a box in which no word is broken (words too long for any box do not count). */
function wordWidth(nodes: FlowNode[], sizePt: number, theme: SlideTheme, measure: Measure): number {
  const s = sizesFor(sizePt, theme.minFontPt);
  const most = MAX_NODE_W - STRIP - 2 * PAD;
  const fonts = { family: theme.bodyFont, monoFamily: theme.monoFont };
  let width = 0;
  for (const t of nodes) {
    for (const [runs, pt] of [
      [t.tag, s.small],
      [t.title, s.title],
      [t.gains, s.small],
    ] as const) {
      for (const run of runs) {
        for (const word of run.text.split(/\s+/)) {
          const w = measure(word, { ...fonts, sizePt: pt }, run);
          if (w <= most) width = Math.max(width, w);
        }
      }
    }
  }
  return width + STRIP + 2 * PAD;
}

/**
 * Finds the grid (columns × rows) for a snake flow in `area` at `sizePt`, or null when nothing
 * fits. Prefers few rows, at most PREFERRED_COLS columns, and few empty slots. With `force`,
 * the last candidate is returned whatever its height (its text is then cut).
 */
function fitFlow(
  nodes: FlowNode[],
  area: Area,
  sizePt: number,
  theme: SlideTheme,
  measure: Measure,
  force = false,
): FlowFit | null {
  const n = nodes.length;
  if (n === 0) return null;
  const candidates = Array.from({ length: Math.min(n, MAX_COLS) }, (_, i) => i + 1)
    .map((cols) => ({ cols, rows: Math.ceil(n / cols) }))
    .sort(
      (a, b) =>
        a.rows +
          (a.cols > PREFERRED_COLS ? 10 : 0) -
          (b.rows + (b.cols > PREFERRED_COLS ? 10 : 0)) || a.rows * a.cols - b.rows * b.cols,
    );
  const words = force ? 0 : wordWidth(nodes, sizePt, theme, measure);
  for (const { cols, rows } of candidates) {
    const nodeW = Math.min(force ? area.w : MAX_NODE_W, (area.w - (cols - 1) * GAP_X) / cols);
    if (nodeW < Math.max(MIN_NODE_W, words) - 1e-6) continue;
    const text = Math.max(...nodes.map((t) => nodeHeight(t, nodeW, sizePt, theme, measure)));
    const most = (area.h - (rows - 1) * GAP_Y) / rows;
    if (text <= most + 1e-6) {
      return { cols, rows, nodeW, nodeH: Math.min(text + AIR, most), sizePt };
    }
    if (force) return { cols, rows, nodeW, nodeH: most, sizePt };
  }
  return null;
}

/** Position of step `i` in a snake grid: rows alternate left→right and right→left. */
export function snakeCell(i: number, cols: number): { row: number; col: number } {
  const row = Math.floor(i / cols);
  const c = i % cols;
  return { row, col: row % 2 === 0 ? c : cols - 1 - c };
}

function fontSizes(theme: SlideTheme): number[] {
  const sizes: number[] = [];
  for (let s = Math.max(STEP_FONT_PT, theme.minFontPt); s >= theme.minFontPt; s--) sizes.push(s);
  return sizes;
}

/** Which slide of the path an area is asked for. */
export type FlowPart = 'only' | 'first' | 'middle' | 'last';

export interface FlowPages {
  /** One list of elements per slide. */
  pages: SlideElement[][];
  /**
   * `chain`: boxes and arrows, `graph`: branches on one slide, `list`: branches as numbered
   * steps saying where each one leads.
   */
  mode: 'chain' | 'graph' | 'list';
  /** The starting position and goal have no box: say them next to the graph. */
  endsLeftOut: boolean;
  /** Numbers (from 1) of the steps whose text is cut because it is too long for a slide. */
  cut: number[];
}

/** Lays the attack path out in the areas given for each slide. Never draws outside them. */
export function flowPages(
  scenario: Scenario,
  findings: Map<string, Finding>,
  areaFor: (part: FlowPart) => Area,
  theme: SlideTheme,
  measure: Measure,
): FlowPages {
  const steps = stepNodes(scenario, findings, theme);
  if (!steps.length) return { pages: [], mode: 'chain', endsLeftOut: true, cut: [] };
  const start = endNode('start', scenario.start, theme);
  const goal = endNode('goal', scenario.goal, theme);
  const succ = successors(scenario.steps);
  let mode: FlowPages['mode'] = 'chain';
  if (!isLinear(succ)) {
    const area = areaFor('only');
    const ends = withEnds(steps, succ, start, goal);
    const whole = graphFlow(ends.nodes, ends.succ, area, theme, measure);
    if (whole) return { pages: [whole], mode: 'graph', endsLeftOut: false, cut: [] };
    const inner = graphFlow(steps, succ, area, theme, measure);
    if (inner) return { pages: [inner], mode: 'graph', endsLeftOut: true, cut: [] };
    // Too wide or too high: numbered steps, each saying which ones it leads to.
    mode = 'list';
    const S = LABELS[theme.language].scenario;
    steps.forEach((node, i) => {
      const next = succ[i] ?? [];
      const to = next.length ? next.map((j) => j + 1).join(', ') : S.goal.toLowerCase();
      const lead = { text: `(${S.leadsTo} ${to})` };
      node.gains = node.gains.length ? [...node.gains, { text: ' ' }, lead] : [lead];
    });
  }
  const nodes = [...(start ? [start] : []), ...steps, ...(goal ? [goal] : [])];
  const offset = start ? 1 : 0;
  const cut: number[] = [];
  let at = 0;
  const pages = splitChain(nodes, areaFor, theme, measure).map(({ fit, area, count }) => {
    const drawn = chainElements(
      nodes.slice(at, at + count),
      fit,
      area,
      theme,
      measure,
      mode === 'chain',
    );
    for (const i of drawn.cut) if (nodes[at + i]?.kind === 'step') cut.push(at + i - offset + 1);
    at += count;
    return drawn.elements;
  });
  return { pages, mode, endsLeftOut: false, cut };
}

/** The graph with a box before every first step and one after every last step. */
function withEnds(
  steps: FlowNode[],
  succ: number[][],
  start: FlowNode | null,
  goal: FlowNode | null,
): { nodes: FlowNode[]; succ: number[][] } {
  const shift = start ? 1 : 0;
  const nodes = [...(start ? [start] : []), ...steps, ...(goal ? [goal] : [])];
  const last = nodes.length - 1;
  const hasParent = new Set(succ.flat());
  const links = succ.map((next) => (next.length ? next.map((j) => j + shift) : goal ? [last] : []));
  if (start) links.unshift(steps.flatMap((_, i) => (hasParent.has(i) ? [] : [i + shift])));
  if (goal) links.push([]);
  return { nodes, succ: links };
}

/** Fewest slides that hold the chain, each about as full as the others. */
function splitChain(
  nodes: FlowNode[],
  areaFor: (part: FlowPart) => Area,
  theme: SlideTheme,
  measure: Measure,
): { fit: FlowFit; area: Area; count: number }[] {
  const only = areaFor('only');
  for (const size of fontSizes(theme)) {
    const fit = fitFlow(nodes, only, size, theme, measure);
    if (fit) return [{ fit, area: only, count: nodes.length }];
  }
  if (nodes.length === 1) {
    const fit = fitFlow(nodes, only, theme.minFontPt, theme, measure, true);
    return fit ? [{ fit, area: only, count: 1 }] : [];
  }
  for (let slides = 2; slides <= nodes.length; slides++) {
    for (const size of fontSizes(theme)) {
      // One box per slide at the minimum size: its text is cut if it still does not fit.
      const force = slides === nodes.length && size === theme.minFontPt;
      const out: { fit: FlowFit; area: Area; count: number }[] = [];
      let at = 0;
      for (let p = 0; p < slides; p++) {
        const area = areaFor(p === 0 ? 'first' : p === slides - 1 ? 'last' : 'middle');
        const left = nodes.length - at;
        let count = Math.ceil(left / (slides - p));
        let fit: FlowFit | null = null;
        for (; count > 0 && !fit; count--) {
          fit = fitFlow(nodes.slice(at, at + count), area, size, theme, measure, force);
          if (fit) break;
        }
        if (!fit) break;
        out.push({ fit, area, count });
        at += count;
      }
      if (at === nodes.length && out.length === slides) return out;
    }
  }
  return [];
}

function chainElements(
  nodes: FlowNode[],
  fit: FlowFit,
  area: Area,
  theme: SlideTheme,
  measure: Measure,
  arrows: boolean,
): { elements: SlideElement[]; cut: number[] } {
  const usedW = fit.cols * fit.nodeW + (fit.cols - 1) * GAP_X;
  const usedH = fit.rows * fit.nodeH + (fit.rows - 1) * GAP_Y;
  const x0 = area.x + (area.w - usedW) / 2;
  const y0 = area.y + Math.max(0, (area.h - usedH) / 2);
  const box = (i: number) => {
    // Without arrows the steps read like text: every row from the left.
    const { row, col } = arrows
      ? snakeCell(i, fit.cols)
      : { row: Math.floor(i / fit.cols), col: i % fit.cols };
    return { x: x0 + col * (fit.nodeW + GAP_X), y: y0 + row * (fit.nodeH + GAP_Y), row };
  };
  const elements: SlideElement[] = [];
  // Connectors first, so nodes sit on top of them.
  for (let i = 0; arrows && i + 1 < nodes.length; i++) {
    const a = box(i);
    const b = box(i + 1);
    const line =
      a.row === b.row
        ? b.x > a.x
          ? { x1: a.x + fit.nodeW, y1: a.y + fit.nodeH / 2, x2: b.x, y2: b.y + fit.nodeH / 2 }
          : { x1: a.x, y1: a.y + fit.nodeH / 2, x2: b.x + fit.nodeW, y2: b.y + fit.nodeH / 2 }
        : { x1: a.x + fit.nodeW / 2, y1: a.y + fit.nodeH, x2: b.x + fit.nodeW / 2, y2: b.y };
    elements.push({
      kind: 'line',
      ...line,
      color: theme.colors.muted,
      widthPt: 1.75,
      arrowEnd: true,
    });
  }
  const cut: number[] = [];
  nodes.forEach((node, i) => {
    const { x, y } = box(i);
    const r = { x, y, w: fit.nodeW, h: fit.nodeH };
    const drawn = nodeElements(node, r, fit.sizePt, theme, measure);
    elements.push(...drawn.elements);
    if (drawn.cut) cut.push(i);
  });
  return { elements, cut };
}

/** One box: outline, severity strip, tag, title and gains. The two ends are filled boxes. */
function nodeElements(
  node: FlowNode,
  r: Area,
  sizePt: number,
  theme: SlideTheme,
  measure: Measure,
): { elements: SlideElement[]; cut: boolean } {
  const c = theme.colors;
  const style = theme.report ?? DEFAULT_REPORT_STYLE;
  const s = sizesFor(sizePt, theme.minFontPt);
  const fonts = { family: theme.bodyFont, monoFamily: theme.monoFont };
  const elements: SlideElement[] = [];
  const { x, y } = r;
  const end = node.kind !== 'step';
  const goal = node.kind === 'goal';
  if (end) {
    elements.push({
      kind: 'rect',
      ...r,
      fill: goal ? style.dark : style.light,
      radius: 0.12,
      stroke: goal ? style.dark : style.primary,
      strokePt: 1,
    });
  } else {
    elements.push(
      {
        kind: 'rect',
        ...r,
        fill: node.missing ? c.background : mix(c.background, c.text, 0.04),
        stroke: node.breaker ? style.accent : mix(c.background, c.text, 0.35),
        strokePt: node.breaker ? 2.5 : 0.75,
        dashed: node.missing,
      },
      { kind: 'rect', x, y, w: STRIP, h: r.h, fill: node.strip },
    );
  }
  const innerX = x + STRIP + PAD;
  const innerW = r.w - STRIP - 2 * PAD;
  const bottom = y + r.h - PAD + 1e-6;
  const need = Math.min(r.h, nodeHeight(node, r.w, sizePt, theme, measure));
  let ty = y + PAD + Math.max(0, (r.h - need) / 2);
  let cut = false;
  const add = (runs: TextRun[], pt: number, color: string, role: string) => {
    if (!runs.length) return;
    const tb = textBox(
      [{ runs }],
      {
        role,
        x: innerX,
        y: ty,
        w: innerW,
        h: Math.max(0, bottom - ty),
        sizePt: pt,
        color,
        ...fonts,
      },
      measure,
    );
    tb.h = tb.lines.length * ptToIn(pt) * LINE_HEIGHT;
    if (tb.hiddenLines) cut = true;
    ty += tb.h;
    if (tb.lines.length) elements.push(tb);
  };
  const onEnd = goal ? style.onPrimary : style.primary;
  // An accent chosen for fills can be too light for small text: tags keep the text colours.
  add(node.tag, s.small, end ? onEnd : node.breaker ? c.text : c.muted, 'step-tag');
  add(node.title, s.title, goal ? style.onPrimary : c.text, end ? node.kind : 'step-title');
  add(node.gains, s.small, c.accent, 'step-gains');
  return { elements, cut };
}

/**
 * Branching paths in `area`: a step's column is its longest path from a start, with an arrow for
 * every link. Text goes down to the theme minimum; null when it still does not fit.
 */
function graphFlow(
  nodes: FlowNode[],
  succ: number[][],
  area: Area,
  theme: SlideTheme,
  measure: Measure,
): SlideElement[] | null {
  const cols = columns(succ);
  const rows = Math.max(...cols.map((c) => c.length));
  const nodeW = Math.min(MAX_NODE_W, (area.w - (cols.length - 1) * GRAPH_GAP_X) / cols.length);
  if (nodeW < GRAPH_MIN_NODE_W) return null;
  const heightAt = (size: number) =>
    Math.max(...nodes.map((t) => nodeHeight(t, nodeW, size, theme, measure)));
  // Links that skip a column go round it: keep a lane free above and below.
  const most = (area.h - 2 * GRAPH_GAP_Y - (rows - 1) * GRAPH_GAP_Y) / rows;
  const size = fontSizes(theme).find((pt) => heightAt(pt) <= most + 1e-6);
  if (size === undefined) return null;
  const nodeH = Math.min(most, heightAt(size) + AIR / 2);

  const usedW = cols.length * nodeW + (cols.length - 1) * GRAPH_GAP_X;
  const x0 = area.x + (area.w - usedW) / 2;
  const pos = new Map<number, { x: number; y: number }>();
  cols.forEach((col, k) => {
    const colH = col.length * nodeH + (col.length - 1) * GRAPH_GAP_Y;
    const top = area.y + Math.max(0, (area.h - colH) / 2);
    col.forEach((i, r) =>
      pos.set(i, { x: x0 + k * (nodeW + GRAPH_GAP_X), y: top + r * (nodeH + GRAPH_GAP_Y) }),
    );
  });

  const colOf = new Map<number, number>();
  cols.forEach((col, k) => col.forEach((i) => colOf.set(i, k)));
  const flow: SlideElement[] = [];
  const segment = (x1: number, y1: number, x2: number, y2: number, arrowEnd = false) =>
    flow.push({ kind: 'line', x1, y1, x2, y2, color: theme.colors.muted, widthPt: 1.5, arrowEnd });
  succ.forEach((next, i) => {
    const a = pos.get(i);
    next.forEach((j) => {
      const b = pos.get(j);
      const from = colOf.get(i) ?? 0;
      const to = colOf.get(j) ?? 0;
      if (!a || !b) return;
      const x1 = a.x + nodeW;
      const y1 = a.y + nodeH / 2;
      const y2 = b.y + nodeH / 2;
      if (to - from <= 1) {
        segment(x1, y1, b.x, y2, true);
        return;
      }
      // The link skips columns: go round the steps in between, above or below them, with
      // right-angle segments in the gaps, so it never seems to enter another step.
      const between = cols
        .slice(from + 1, to)
        .flat()
        .map((k) => pos.get(k));
      const top = Math.min(...between.map((p) => p?.y ?? Infinity));
      const bottom = Math.max(...between.map((p) => (p?.y ?? -Infinity) + nodeH));
      const above = top - GRAPH_GAP_Y / 2;
      const below = bottom + GRAPH_GAP_Y / 2;
      const mid = (y1 + y2) / 2;
      const lane = Math.abs(mid - above) <= Math.abs(mid - below) ? above : below;
      const gx1 = x1 + GRAPH_GAP_X / 2;
      const gx2 = b.x - GRAPH_GAP_X / 2;
      segment(x1, y1, gx1, y1);
      segment(gx1, y1, gx1, lane);
      segment(gx1, lane, gx2, lane);
      segment(gx2, lane, gx2, y2);
      segment(gx2, y2, b.x, y2, true);
    });
  });
  nodes.forEach((node, i) => {
    const p = pos.get(i);
    if (p)
      flow.push(...nodeElements(node, { ...p, w: nodeW, h: nodeH }, size, theme, measure).elements);
  });
  return flow;
}
