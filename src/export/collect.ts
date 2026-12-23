import type { SlideTheme } from '../slides/theme';

/** A file name safe on every OS: letters, digits, dots and dashes. */
export function safeFileName(name: string, fallback: string): string {
  const clean = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}.]+/gu, '-')
    .replace(/^[-.]+|-+$/g, '')
    .slice(0, 80);
  return clean || fallback;
}

export const PPTX_TYPE =
  'application/vnd.openxmlformats-officedocument.presentationml.presentation';

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Copies a PNG to the clipboard. Throws with a user-facing message if the browser refuses. */
export async function copyPng(png: Blob): Promise<void> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    throw new Error('This browser cannot copy images. Download the PNG instead.');
  }
  // Clipboard API, not document.write: no HTML is involved.
  // eslint-disable-next-line no-restricted-syntax
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
}

export async function copyText(text: string): Promise<void> {
  if (!navigator.clipboard?.writeText) throw new Error('This browser cannot copy text here.');
  await navigator.clipboard.writeText(text);
}

export const langTag = (theme: SlideTheme) => (theme.language === 'fr' ? 'fr-FR' : 'en-US');
