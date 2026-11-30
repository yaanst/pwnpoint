/**
 * Redaction, highlight and crop as pure operations on RGBA pixels, so they can be unit-tested and
 * applied at full resolution regardless of how the image is displayed.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Pixelation square size, relative to the area: large is the safest. */
export type PixelSize = 'large' | 'medium' | 'small';
export const PIXEL_SIZES: readonly PixelSize[] = ['large', 'medium', 'small'];

/** An image edit: hide (black box, pixelation) or highlight (red frame) an area. */
export type Redaction =
  | { kind: 'box'; rect: Rect }
  | { kind: 'pixelate'; rect: Rect; size?: PixelSize }
  | { kind: 'highlight'; rect: Rect };

/** Colour of the highlight frame. */
export const HIGHLIGHT_RGB = [230, 0, 0] as const;

/** Frame thickness for an image: at least 3 px, thicker on large screenshots. */
export const highlightWidth = (width: number, height: number) =>
  Math.max(3, Math.round(Math.max(width, height) / 320));

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Rectangle from two drag points, in any direction, clamped to the image, in whole pixels. */
export function rectFromPoints(
  a: { x: number; y: number },
  b: { x: number; y: number },
  width: number,
  height: number,
): Rect {
  const x0 = Math.max(0, Math.min(a.x, b.x));
  const y0 = Math.max(0, Math.min(a.y, b.y));
  const x1 = Math.min(width, Math.max(a.x, b.x));
  const y1 = Math.min(height, Math.max(a.y, b.y));
  const x = Math.floor(x0);
  const y = Math.floor(y0);
  return { x, y, w: Math.max(0, Math.ceil(x1) - x), h: Math.max(0, Math.ceil(y1) - y) };
}

export function clampRect(r: Rect, width: number, height: number): Rect {
  return rectFromPoints({ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, width, height);
}

export const isEmpty = (r: Rect) => r.w < 1 || r.h < 1;

/** Fills a rectangle with opaque black. */
export function fillBlack(p: Pixels, rect: Rect): void {
  const r = clampRect(rect, p.width, p.height);
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      const i = (y * p.width + x) * 4;
      p.data[i] = 0;
      p.data[i + 1] = 0;
      p.data[i + 2] = 0;
      p.data[i + 3] = 255;
    }
  }
}

/** Per size: the share of the area's shorter side one square covers, and its minimum in px. */
const PIXEL_RULES: Record<PixelSize, { divisor: number; min: number }> = {
  large: { divisor: 4, min: 16 },
  medium: { divisor: 8, min: 8 },
  small: { divisor: 16, min: 4 },
};

/**
 * Block size for pixelation. Large (the default) is coarse on purpose: at least 16 px and 1/4 of
 * the shorter side of the area, because fine pixelation of text can be reversed. Medium and small
 * give smaller squares (at least 8 and 4 px) when a coarse look hides too much context.
 */
export function pixelBlockSize(rect: Rect, size: PixelSize = 'large'): number {
  const { divisor, min } = PIXEL_RULES[size];
  return Math.max(min, Math.ceil(Math.min(rect.w, rect.h) / divisor));
}

/** Replaces each block of the rectangle by its average colour (fully opaque). */
export function pixelate(p: Pixels, rect: Rect, block = pixelBlockSize(rect)): void {
  const r = clampRect(rect, p.width, p.height);
  for (let by = r.y; by < r.y + r.h; by += block) {
    for (let bx = r.x; bx < r.x + r.w; bx += block) {
      const ex = Math.min(bx + block, r.x + r.w);
      const ey = Math.min(by + block, r.y + r.h);
      let red = 0;
      let green = 0;
      let blue = 0;
      let n = 0;
      for (let y = by; y < ey; y++) {
        for (let x = bx; x < ex; x++) {
          const i = (y * p.width + x) * 4;
          red += p.data[i] ?? 0;
          green += p.data[i + 1] ?? 0;
          blue += p.data[i + 2] ?? 0;
          n++;
        }
      }
      const avg = [red / n, green / n, blue / n].map(Math.round);
      for (let y = by; y < ey; y++) {
        for (let x = bx; x < ex; x++) {
          const i = (y * p.width + x) * 4;
          p.data[i] = avg[0] ?? 0;
          p.data[i + 1] = avg[1] ?? 0;
          p.data[i + 2] = avg[2] ?? 0;
          p.data[i + 3] = 255;
        }
      }
    }
  }
}

/** Draws a red frame `line` px thick just inside the rectangle (the inside is left as is). */
export function strokeRed(p: Pixels, rect: Rect, line = highlightWidth(p.width, p.height)): void {
  const r = clampRect(rect, p.width, p.height);
  const t = Math.max(1, Math.min(line, Math.ceil(r.w / 2), Math.ceil(r.h / 2)));
  for (let y = r.y; y < r.y + r.h; y++) {
    const edgeRow = y < r.y + t || y >= r.y + r.h - t;
    for (let x = r.x; x < r.x + r.w; x++) {
      if (!edgeRow && x >= r.x + t && x < r.x + r.w - t) continue;
      const i = (y * p.width + x) * 4;
      p.data[i] = HIGHLIGHT_RGB[0];
      p.data[i + 1] = HIGHLIGHT_RGB[1];
      p.data[i + 2] = HIGHLIGHT_RGB[2];
      p.data[i + 3] = 255;
    }
  }
}

/** Copy of a rectangle of the image. */
export function crop(p: Pixels, rect: Rect): Pixels {
  const r = clampRect(rect, p.width, p.height);
  const data = new Uint8ClampedArray(r.w * r.h * 4);
  for (let y = 0; y < r.h; y++) {
    const from = ((r.y + y) * p.width + r.x) * 4;
    data.set(p.data.subarray(from, from + r.w * 4), y * r.w * 4);
  }
  return { data, width: r.w, height: r.h };
}

/** Applies redactions (in order) then the optional crop, on a copy. */
export function applyEdits(source: Pixels, redactions: Redaction[], cropRect?: Rect): Pixels {
  const p: Pixels = {
    data: new Uint8ClampedArray(source.data),
    width: source.width,
    height: source.height,
  };
  for (const r of redactions) {
    if (r.kind === 'box') fillBlack(p, r.rect);
    else if (r.kind === 'highlight') strokeRed(p, r.rect);
    else pixelate(p, r.rect, pixelBlockSize(r.rect, r.size));
  }
  return cropRect && !isEmpty(clampRect(cropRect, p.width, p.height)) ? crop(p, cropRect) : p;
}
