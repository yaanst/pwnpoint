/**
 * Text written by a scanner → the app's Markdown-lite. The result is only ever shown as text:
 * tags are dropped, never rendered. Pure.
 */

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  bull: '•',
};

const decodeEntities = (t: string) =>
  t.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]+);/gi, (whole, e: string) => {
    if (!e.startsWith('#')) return NAMED[e.toLowerCase()] ?? whole;
    const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

/** Keeps `*`, `` ` `` and `\` as typed: they are not formatting in a scanner's text. */
const escapeMarks = (t: string) => t.replace(/[\\*`]/g, '\\$&');

/** Paragraphs as they read: no spaces at the ends of lines, one blank line at most. */
const tidy = (t: string) =>
  t
    .split('\n')
    .map((l) => l.replace(/[ \t\u00a0]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** Plain text cut into lines of about 70 characters (Nessus) → paragraphs and bullets. */
export function unwrapText(source: string): string {
  const out: string[] = [];
  let open = false; // The next line continues the current paragraph or bullet.
  for (const raw of source.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) {
      if (out.length && out[out.length - 1] !== '') out.push('');
      open = false;
      continue;
    }
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    const text = escapeMarks(bullet?.[1] ?? line);
    if (bullet) out.push(`- ${text}`);
    else if (open) out[out.length - 1] += ` ${text}`;
    else out.push(text);
    open = true;
  }
  return tidy(out.join('\n'));
}

const BLOCKS = new Set([
  'p',
  'div',
  'ul',
  'ol',
  'table',
  'pre',
  'h1',
  'h2',
  'h3',
  'h4',
  'blockquote',
]);

/** Simple HTML (Burp) → Markdown-lite: paragraphs, bullets and bold are kept, tags are not. */
export function htmlToText(html: string): string {
  let out = '';
  let bold = 0;
  let pre = 0;
  // A tag, or text up to the next one. A lone "<" is text.
  for (const [, close, tag, text, lone] of html.matchAll(
    /<(\/?)([a-z][a-z0-9]*)\b[^>]*>|([^<]+)|(<)/gi,
  )) {
    if (text !== undefined || lone !== undefined) {
      const t = decodeEntities(text ?? '<');
      out += escapeMarks(pre ? t : t.replace(/\s+/g, ' '));
      continue;
    }
    const name = (tag ?? '').toLowerCase();
    if (name === 'pre') pre = Math.max(0, pre + (close ? -1 : 1));
    if (name === 'br' || name === 'tr') out += '\n';
    else if (name === 'li') out += close ? '' : '\n- ';
    else if (name === 'td' || name === 'th') out += close ? ' ' : '';
    else if (BLOCKS.has(name)) out += '\n\n';
    else if (name === 'b' || name === 'strong') {
      if (!close && bold++ === 0) out += '\ue000';
      else if (close && bold > 0 && --bold === 0) out += '\ue001';
    }
  }
  if (bold) out += '\ue001';
  // Bold inside one line only, its marks against the words.
  const marked = out.replace(/\ue000([^\ue000\ue001]*)\ue001/g, (_, t: string) => {
    const inner = t.trim();
    if (!inner || inner.includes('\n')) return t;
    return `${/^\s/.test(t) ? ' ' : ''}**${inner}**${/\s$/.test(t) ? ' ' : ''}`;
  });
  return tidy(marked.replace(/[\ue000\ue001]/g, '')).replace(/\n\n(?=- )/g, '\n');
}

/** Addresses of the links of an HTML text, in order, once each. */
export function linksOf(html: string): string[] {
  const urls = [...html.matchAll(/<a\s[^>]*?href\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map((m) =>
    decodeEntities(m[1] ?? m[2] ?? '').trim(),
  );
  return [...new Set(urls.filter((u) => /^https?:\/\//i.test(u)))];
}
