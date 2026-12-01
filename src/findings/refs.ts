/**
 * References kept from an imported file (e.g. "VLN.05a", "REC01"). An item with one shows it
 * instead of the reference PwnPoint builds from its category and number.
 */

export const MAX_REF_LENGTH = 32;

/** A reference as stored: trimmed, spaces collapsed, no control characters, 32 at most. */
export function cleanRef(text: string): string {
  return (
    text
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_REF_LENGTH)
      .trim()
  );
}

/** The last number in a reference (VLN.05a → 5, REC01 → 1, REC.ACC.03 → 3), or null. */
export function refNumber(ref: string): number | null {
  const runs = ref.match(/[0-9]+/g);
  const last = runs?.at(-1);
  if (!last) return null;
  const n = Number(last.slice(-9));
  return n >= 1 ? n : null;
}

/** Orders references as people read them: VLN.2 before VLN.10, VLN.05a before VLN.05b. */
export const compareRefs = (a: string, b: string): number =>
  a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
