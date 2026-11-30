import { describe, expect, it } from 'vitest';
import { buildCoverSlide, fitImage, type Slide, type TextElement, toParagraphs } from './layout';
import { fakeMeasure } from './testing';
import { DEFAULT_THEME } from './theme';
import { lineText } from './wrap';

const texts = (s: Slide, role: string) =>
  s.elements.filter((e): e is TextElement => e.kind === 'text' && e.role === role);
const textOf = (e: TextElement) => e.lines.map((l) => lineText(l.line)).join(' / ');
/** The first text element with this role; fails the test clearly if there is none. */
function first(s: Slide, role: string): TextElement {
  const e = texts(s, role)[0];
  if (!e) throw new Error(`no ${role} element`);
  return e;
}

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

describe('buildCoverSlide', () => {
  it('shows the project, subtitle, date and count in the slide language', () => {
    const s = buildCoverSlide(
      'ACME',
      '20 novembre 2026',
      3,
      { ...DEFAULT_THEME, language: 'fr' },
      fakeMeasure,
    );
    expect(textOf(first(s, 'cover-title'))).toBe('ACME');
    expect(textOf(first(s, 'cover-subtitle'))).toBe('Audit de sécurité : vulnérabilités');
    expect(textOf(first(s, 'cover-meta'))).toBe('20 novembre 2026 · 3 vulnérabilités');
    expect(s.warnings).toEqual([]);
  });
  it('warns when the project name needs more than two lines', () => {
    const s = buildCoverSlide('x '.repeat(200), 'today', 1, DEFAULT_THEME, fakeMeasure);
    expect(s.warnings).toEqual(['The project name is too long for the cover. Shorten it.']);
  });
});
