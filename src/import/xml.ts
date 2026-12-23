/**
 * Small XML parser for the parts of an Excel file: elements, attributes, text, CDATA and the
 * predefined and numeric entities. No DTD (a DOCTYPE is refused, so no entity expansion), no
 * namespaces resolution: names keep their prefix and callers compare local names. Pure, so it
 * runs the same in tests and in the browser.
 */

export interface XmlElement {
  name: string;
  /** The name without its namespace prefix. */
  local: string;
  attrs: Record<string, string>;
  children: XmlNode[];
}
export type XmlNode = XmlElement | string;

export class XmlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XmlError';
  }
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

const decode = (text: string): string =>
  text.includes('&')
    ? text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (whole, e: string) => {
        if (e.startsWith('#')) {
          const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
          return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '�';
        }
        return ENTITIES[e] ?? whole;
      })
    : text;

const localName = (name: string) => name.slice(name.indexOf(':') + 1);

/**
 * Parses `xml` into its root element. `maxNodes` bounds the work on hostile input. A document type
 * declaration is refused, or with `skipDoctype` ignored: the entities it declares stay as text.
 */
export function parseXml(
  xml: string,
  maxNodes = 5_000_000,
  options: { skipDoctype?: boolean } = {},
): XmlElement {
  const root: XmlElement = { name: '#document', local: '#document', attrs: {}, children: [] };
  const stack: XmlElement[] = [root];
  let nodes = 0;
  let at = 0;
  const top = () => stack[stack.length - 1] as XmlElement;
  const count = () => {
    if (++nodes > maxNodes) throw new XmlError('The file is too large to read.');
  };
  while (at < xml.length) {
    const lt = xml.indexOf('<', at);
    if (lt < 0) {
      if (xml.slice(at).trim()) top().children.push(decode(xml.slice(at)));
      break;
    }
    if (lt > at) {
      const text = xml.slice(at, lt);
      if (stack.length > 1) {
        count();
        top().children.push(decode(text));
      }
    }
    if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt);
      if (end < 0) throw new XmlError('Unclosed processing instruction.');
      at = end + 2;
    } else if (xml.startsWith('<!', lt) && xml.startsWith('--', lt + 2)) {
      // (Never write the comment opener as one literal: it would break the inlined HTML.)
      const end = xml.indexOf('-->', lt);
      if (end < 0) throw new XmlError('Unclosed comment.');
      at = end + 3;
    } else if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt);
      if (end < 0) throw new XmlError('Unclosed CDATA section.');
      count();
      top().children.push(xml.slice(lt + 9, end));
      at = end + 3;
    } else if (options.skipDoctype && stack.length === 1 && xml.startsWith('<!DOCTYPE', lt)) {
      const close = xml.indexOf('>', lt);
      const inner = xml.indexOf('[', lt);
      const subset = inner >= 0 && inner < close;
      const end = subset ? /\]\s*>/.exec(xml.slice(inner)) : null;
      if (close < 0 || (subset && !end)) throw new XmlError('Unclosed document type.');
      at = end ? inner + end.index + end[0].length : close + 1;
    } else if (xml.startsWith('<!', lt)) {
      throw new XmlError('Document type declarations are not allowed.');
    } else if (xml.startsWith('</', lt)) {
      const end = xml.indexOf('>', lt);
      if (end < 0) throw new XmlError('Unclosed tag.');
      const name = xml.slice(lt + 2, end).trim();
      const open = stack.pop();
      if (!open || open === root || open.name !== name) {
        throw new XmlError(`Unexpected closing tag </${name}>.`);
      }
      at = end + 1;
    } else {
      // Start tag: name, then attributes until > or />.
      const m = /^<([^\s/>]+)/.exec(xml.slice(lt, lt + 256));
      if (!m?.[1]) throw new XmlError('Bad tag.');
      const name = m[1];
      let i = lt + m[0].length;
      const attrs: Record<string, string> = Object.create(null) as Record<string, string>;
      let selfClosing = false;
      for (;;) {
        while (i < xml.length && /\s/.test(xml[i] as string)) i++;
        if (xml.startsWith('/>', i)) {
          selfClosing = true;
          i += 2;
          break;
        }
        if (xml[i] === '>') {
          i++;
          break;
        }
        const a = /^([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/.exec(xml.slice(i, i + 65536));
        if (!a?.[1]) throw new XmlError(`Bad attribute in <${name}>.`);
        attrs[a[1]] = decode(a[3] ?? a[4] ?? '');
        i += a[0].length;
      }
      count();
      const el: XmlElement = { name, local: localName(name), attrs, children: [] };
      if (stack.length === 1 && root.children.some((c) => typeof c !== 'string')) {
        throw new XmlError('More than one root element.');
      }
      top().children.push(el);
      if (!selfClosing) {
        if (stack.length > 256) throw new XmlError('The file is nested too deeply.');
        stack.push(el);
      }
      at = i;
    }
  }
  if (stack.length !== 1) throw new XmlError('Unclosed element.');
  const first = root.children.find((c): c is XmlElement => typeof c !== 'string');
  if (!first) throw new XmlError('Empty document.');
  return first;
}

/** Child elements with this local name. */
export const childrenNamed = (el: XmlElement, local: string): XmlElement[] =>
  el.children.filter((c): c is XmlElement => typeof c !== 'string' && c.local === local);

/** First child element with this local name. */
export const childNamed = (el: XmlElement, local: string): XmlElement | undefined =>
  el.children.find((c): c is XmlElement => typeof c !== 'string' && c.local === local);

/** All text under the element, in document order. */
export function textOf(el: XmlElement): string {
  let out = '';
  for (const c of el.children) out += typeof c === 'string' ? c : textOf(c);
  return out;
}

/** An attribute by local name (e.g. "id" finds "r:id"). */
export function attrLocal(el: XmlElement, local: string): string | undefined {
  for (const [k, v] of Object.entries(el.attrs)) if (localName(k) === local) return v;
  return undefined;
}
