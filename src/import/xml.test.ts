import { describe, expect, it } from 'vitest';
import { attrLocal, childNamed, childrenNamed, parseXml, textOf, XmlError } from './xml';

describe('parseXml', () => {
  it('reads elements, attributes, text, entities and CDATA', () => {
    const root = parseXml(
      `<?xml version="1.0"?>\n<!-- c --><x:a xmlns:x="u" k='1' r:id="rId2"><b>A &amp; B &#233;&#x1F600; &lt;</b><b/><c><![CDATA[<raw>]]></c></x:a>`,
    );
    expect(root.local).toBe('a');
    expect(root.name).toBe('x:a');
    expect(root.attrs.k).toBe('1');
    expect(attrLocal(root, 'id')).toBe('rId2');
    expect(childrenNamed(root, 'b')).toHaveLength(2);
    expect(textOf(childNamed(root, 'b') ?? root)).toBe('A & B é😀 <');
    expect(textOf(childNamed(root, 'c') ?? root)).toBe('<raw>');
  });

  it('refuses a DOCTYPE, so no entity expansion', () => {
    expect(() => parseXml('<!DOCTYPE a [<!ENTITY x "xxxxxxxx">]><a>&x;</a>')).toThrow(XmlError);
  });

  it('refuses malformed documents', () => {
    for (const bad of ['<a><b></a>', '<a>', '', '<a></a><b/>', '<a b=1/>', '<a><!-- x</a>']) {
      expect(() => parseXml(bad), bad).toThrow(XmlError);
    }
  });

  it('keeps unknown entities as text and bounds the work', () => {
    expect(textOf(parseXml('<a>&nbsp;</a>'))).toBe('&nbsp;');
    expect(() => parseXml(`<a>${'<b/>'.repeat(20)}</a>`, 10)).toThrow('too large');
    expect(() => parseXml('<a>'.repeat(300) + '</a>'.repeat(300))).toThrow('nested');
  });
});
