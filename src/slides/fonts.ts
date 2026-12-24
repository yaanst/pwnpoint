const SAMPLE = 'mmmmmmmmmmlli WQ@ 0123456789';

/** Width of the sample text with a CSS font list. */
export type FontWidth = (fonts: string) => number;

/**
 * Whether a font is installed. A browser says nothing when a font is missing and uses another one:
 * the text is then as wide as with each of the generic fonts alone.
 */
export function isFontMissing(name: string, width: FontWidth = browserWidth): boolean {
  return ['monospace', 'serif'].every(
    (generic) => width(`"${name}", ${generic}`) === width(generic),
  );
}

let ctx: CanvasRenderingContext2D | null = null;
function browserWidth(fonts: string): number {
  ctx ??= document.createElement('canvas').getContext('2d');
  if (!ctx) return fonts.length; // cannot tell: never "missing"
  ctx.font = `72px ${fonts}`;
  return ctx.measureText(SAMPLE).width;
}
