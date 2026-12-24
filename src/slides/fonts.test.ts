import { expect, it } from 'vitest';
import { isFontMissing } from './fonts';

it('finds a missing font by the width of the fonts that replace it', () => {
  // Courier New is as wide as the monospace font, but not as the serif one.
  const installed: Record<string, number> = { Calibri: 90, 'Courier New': 100 };
  const width = (fonts: string) => {
    const [first, generic] = fonts.split(', ').map((f) => f.replace(/"/g, ''));
    const fallback = { monospace: 100, serif: 80 }[(generic ?? first) as 'serif'];
    return installed[first ?? ''] ?? fallback;
  };
  expect(isFontMissing('Calibri', width)).toBe(false);
  expect(isFontMissing('Courier New', width)).toBe(false);
  expect(isFontMissing('Corporate Sans', width)).toBe(true);
});
