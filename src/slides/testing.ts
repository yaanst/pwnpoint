import type { Measure } from './wrap';

/** Deterministic measure for tests: 0.1 in per character at 10 pt (0.12 in bold), scaled. */
export const fakeMeasure: Measure = (text, font, run) =>
  text.length * (run.bold ? 0.12 : 0.1) * (font.sizePt / 10);

/** About the widths of a real font like Calibri: for tests on content of an ordinary length. */
export const narrowMeasure: Measure = (text, font, run) => fakeMeasure(text, font, run) * 0.6;
