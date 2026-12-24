/**
 * Markdown-lite: the only formatting PwnPoint supports in free text.
 *
 *   **bold**   `inline code`   "- item" or "* item" bullet lines   blank line = new paragraph
 *   A backslash escapes a marker: \* \` \\
 *   Lines between two lines of three backticks are a code block: kept exactly as typed.
 *
 * The parser returns a small tree, never HTML. Renderers (screen, PPTX, PNG, Markdown export)
 * walk the tree, and the screen renderer only creates text nodes and fixed elements, so user
 * text can never inject markup.
 */

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'bold'; children: Inline[] }
  | { type: 'code'; text: string };

/** One visual line: a sequence of inline runs. */
export type Line = Inline[];

export type Block =
  | { type: 'paragraph'; lines: Line[] }
  | { type: 'list'; items: Line[] }
  | { type: 'code'; lines: string[] };

const BULLET = /^\s*[-*]\s+/;

/** Three backticks or more, alone on their line or followed by a language name. */
const FENCE = /^(\s*)(`{3,})[^`]*$/;

export type Segment = { type: 'text'; text: string } | { type: 'code'; lines: string[] };

/**
 * Text and code blocks, in order. As in Markdown, a block is closed by at least as many backticks
 * as opened it, and one that is never closed goes on to the end.
 */
export function splitCode(source: string): Segment[] {
  const out: Segment[] = [];
  let text: string[] = [];
  let code: { fence: number; indent: number; lines: string[] } | null = null;
  const endText = () => {
    if (text.some((l) => l.trim())) out.push({ type: 'text', text: text.join('\n') });
    text = [];
  };
  const endCode = () => {
    const lines = code?.lines ?? [];
    // Blank lines around the code only take room.
    while (lines.length && !lines[0]?.trim()) lines.shift();
    while (lines.length && !lines.at(-1)?.trim()) lines.pop();
    if (lines.length) out.push({ type: 'code', lines });
    code = null;
  };
  for (const raw of source.replace(/\r\n?/g, '\n').split('\n')) {
    const mark = FENCE.exec(raw);
    if (code) {
      const closes = /^\s*`+\s*$/.test(raw) && (mark?.[2]?.length ?? 0) >= code.fence;
      if (closes) endCode();
      // The indent of the opening line is not part of the code.
      else code.lines.push(raw.replace(new RegExp(`^\\s{0,${code.indent}}`), ''));
    } else if (mark) {
      endText();
      code = { fence: mark[2]?.length ?? 3, indent: mark[1]?.length ?? 0, lines: [] };
    } else text.push(raw);
  }
  if (code) endCode();
  endText();
  return out;
}

export const hasCodeBlock = (source: string): boolean =>
  splitCode(source).some((s) => s.type === 'code');

export function parseMarkdownLite(source: string): Block[] {
  return splitCode(source).flatMap((s): Block[] => (s.type === 'code' ? [s] : parseText(s.text)));
}

function parseText(source: string): Block[] {
  const blocks: Block[] = [];
  let current: Block | null = null;

  for (const raw of source.split('\n')) {
    if (raw.trim() === '') {
      current = null;
      continue;
    }
    const bullet = BULLET.exec(raw);
    if (bullet) {
      if (current?.type !== 'list') {
        current = { type: 'list', items: [] };
        blocks.push(current);
      }
      current.items.push(parseInline(raw.slice(bullet[0].length).trimEnd()));
    } else {
      if (current?.type !== 'paragraph') {
        current = { type: 'paragraph', lines: [] };
        blocks.push(current);
      }
      current.lines.push(parseInline(raw.trim()));
    }
  }
  return blocks;
}

/** Parses bold and code spans in one line. Unclosed markers stay literal. */
export function parseInline(line: string): Line {
  const out: Inline[] = [];
  let text = '';
  const flush = () => {
    if (text) out.push({ type: 'text', text });
    text = '';
  };

  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === '\\' && i + 1 < line.length && '*`\\'.includes(line[i + 1] ?? '')) {
      text += line[i + 1];
      i += 2;
    } else if (ch === '`') {
      const end = line.indexOf('`', i + 1);
      if (end > i + 1) {
        flush();
        out.push({ type: 'code', text: line.slice(i + 1, end) });
        i = end + 1;
      } else {
        text += ch;
        i += 1;
      }
    } else if (ch === '*' && line[i + 1] === '*') {
      const end = findClosingBold(line, i + 2);
      if (end > i + 2) {
        flush();
        out.push({ type: 'bold', children: parseInline(line.slice(i + 2, end)) });
        i = end + 2;
      } else {
        text += '**';
        i += 2;
      }
    } else {
      text += ch;
      i += 1;
    }
  }
  flush();
  return out;
}

/** Index of the "**" closing a bold span opened before `from`, skipping code spans and escapes. */
function findClosingBold(line: string, from: number): number {
  for (let i = from; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\') i += 1;
    else if (ch === '`') {
      const end = line.indexOf('`', i + 1);
      if (end > i) i = end;
    } else if (ch === '*' && line[i + 1] === '*') return i;
  }
  return -1;
}

/** Text without formatting markers, e.g. for search, plain-text export or measuring. */
export function inlineToPlain(line: Line): string {
  return line.map((n) => (n.type === 'bold' ? inlineToPlain(n.children) : n.text)).join('');
}

export function toPlainText(blocks: Block[]): string {
  return blocks
    .map((b) =>
      b.type === 'code'
        ? b.lines.join('\n')
        : b.type === 'list'
          ? b.items.map((item) => `• ${inlineToPlain(item)}`).join('\n')
          : b.lines.map(inlineToPlain).join('\n'),
    )
    .join('\n\n');
}
