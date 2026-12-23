import { describe, expect, it } from 'vitest';
import { fitImage, type Paragraph, splitParagraphs, textBox, toParagraphs } from './layout';
import { fakeMeasure } from './testing';
import { lineText } from './wrap';

describe('toParagraphs', () => {
  it('turns Markdown-lite into paragraphs with bold, code and bullets', () => {
    expect(toParagraphs('Use **gMSA** and `klist`\n- one\n- two')).toEqual([
      {
        runs: [
          { text: 'Use ', bold: false },
          { text: 'gMSA', bold: true },
          { text: ' and ', bold: false },
          { text: 'klist', mono: true, bold: false },
        ],
      },
      { runs: [{ text: 'one', bold: false }], bullet: true },
      { runs: [{ text: 'two', bold: false }], bullet: true },
    ]);
  });
});

describe('fitImage', () => {
  it('fits and centres keeping the ratio', () => {
    expect(fitImage(200, 100, { x: 0, y: 0, w: 4, h: 4 })).toEqual({ x: 0, y: 1, w: 4, h: 2 });
    expect(fitImage(100, 200, { x: 0, y: 0, w: 4, h: 4 })).toEqual({ x: 1, y: 0, w: 2, h: 4 });
  });
});

const font = { family: 'Calibri', monoFamily: 'Consolas', sizePt: 10 };
const plain = (ps: Paragraph[]) => ps.map((p) => p.runs.map((r) => r.text).join('')).join(' ');
const squash = (t: string) => t.replace(/\s+/g, '');

describe('splitParagraphs', () => {
  const ps = toParagraphs(
    `Intro **bold words here** and more text to wrap.\n- ${'bullet text '.repeat(12)}\n- last ${'x'.repeat(90)}`,
  );

  it('loses no text, whatever the cut', () => {
    for (let max = 1; max < 20; max++) {
      const { first, rest, lines } = splitParagraphs(ps, max, 3, font, fakeMeasure, true);
      expect(lines).toBeLessThanOrEqual(max);
      expect(first.length).toBeGreaterThan(0);
      expect(squash(plain(first) + plain(rest))).toBe(squash(plain(ps)));
    }
  });

  it('keeps short paragraphs whole, and the end of a bullet indented without a mark', () => {
    const none = splitParagraphs(ps, 1, 3, font, fakeMeasure);
    expect(none.first).toEqual([]);
    const { rest } = splitParagraphs(ps, 4, 3, font, fakeMeasure);
    expect(rest[0]).toMatchObject({ indent: true });
    expect(rest[0]?.bullet).toBeUndefined();
  });
});

describe('textBox', () => {
  const box = (text: string, h: number) =>
    textBox(
      toParagraphs(text),
      { role: 'x', x: 0, y: 0, w: 2, h, color: '#000000', ...font },
      fakeMeasure,
    );

  it('cuts what does not fit with “…”, the same in the lines and in the paragraphs', () => {
    const t = box('one two three four five six seven eight nine ten '.repeat(3), 0.4);
    expect(t.hiddenLines).toBeGreaterThan(0);
    expect(t.lines).toHaveLength(2);
    const drawn = t.lines.map((l) => lineText(l.line)).join(' ');
    expect(drawn.endsWith('…')).toBe(true);
    expect(squash(drawn)).toBe(squash(plain(t.paragraphs)));
  });

  it('leaves out empty paragraphs and line breaks inside a run', () => {
    const t = textBox(
      [{ runs: [{ text: ' ' }] }, { runs: [{ text: 'a\n b' }] }],
      { role: 'x', x: 0, y: 0, w: 2, h: 1, color: '#000000', ...font },
      fakeMeasure,
    );
    expect(plain(t.paragraphs)).toBe('a b');
  });
});
