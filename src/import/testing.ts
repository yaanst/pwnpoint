import { crc32 } from '../evidence/png';

/** Test helpers: build .xlsx files in memory (deflated like Excel's own). */

const utf8 = new TextEncoder();

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export interface TestEntry {
  name: string;
  data: Uint8Array | string;
  /** Default true. */
  deflate?: boolean;
  /** Overrides, to build damaged archives. */
  crc?: number;
  size?: number;
  flags?: number;
}

/** A ZIP archive with deflated (method 8) or stored entries. */
export async function zipEntries(entries: TestEntry[]): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const raw = typeof e.data === 'string' ? utf8.encode(e.data) : e.data;
    const packed = e.deflate === false ? raw : await deflate(raw);
    const name = utf8.encode(e.name);
    const method = e.deflate === false ? 0 : 8;
    const crc = e.crc ?? crc32(raw);
    const size = e.size ?? raw.length;
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, e.flags ?? 0, true);
    lv.setUint16(8, method, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, packed.length, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const c = new Uint8Array(46 + name.length);
    const cv = new DataView(c.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, e.flags ?? 0, true);
    cv.setUint16(10, method, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, packed.length, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    c.set(name, 46);
    parts.push(local, packed);
    central.push(c);
    offset += local.length + packed.length;
  }
  const centralSize = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A cell for `buildXlsx`: plain values, or raw `<c>` content for special cases. */
export type TestCell =
  | string
  | number
  | boolean
  | null
  | { error: string }
  | { date: number; style?: number }
  | { formulaText: string }
  | { inline: string };

export interface TestSheet {
  name: string;
  hidden?: boolean;
  /** rows[r][c], written from A1. */
  rows: TestCell[][];
}

/**
 * A minimal workbook as Excel writes it: shared strings, styles (xf 1 = built-in date 14,
 * xf 2 = custom "dd/mm/yyyy"), one worksheet per sheet.
 */
export async function buildXlsx(
  sheets: TestSheet[],
  opts: { date1904?: boolean } = {},
): Promise<Uint8Array> {
  const strings: string[] = [];
  const shared = (s: string) => {
    const i = strings.indexOf(s);
    return i >= 0 ? i : strings.push(s) - 1;
  };
  const letters = (c: number) => {
    let n = c + 1;
    let out = '';
    while (n > 0) {
      out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  };
  const cell = (v: TestCell, ref: string): string => {
    if (v === null) return '';
    if (typeof v === 'string') return `<c r="${ref}" t="s"><v>${shared(v)}</v></c>`;
    if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
    if (typeof v === 'boolean') return `<c r="${ref}" t="b"><v>${v ? 1 : 0}</v></c>`;
    if ('error' in v) return `<c r="${ref}" t="e"><f>VLOOKUP(A1,X,2,0)</f><v>${v.error}</v></c>`;
    if ('date' in v) return `<c r="${ref}" s="${v.style ?? 1}"><v>${v.date}</v></c>`;
    if ('formulaText' in v) {
      return `<c r="${ref}" t="str"><f>A1&amp;B1</f><v>${esc(v.formulaText)}</v></c>`;
    }
    return `<c r="${ref}" t="inlineStr"><is><t>${esc(v.inline)}</t></is></c>`;
  };
  const sheetXml = sheets.map(
    (s) =>
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      s.rows
        .map(
          (row, r) =>
            `<row r="${r + 1}">${row.map((v, c) => cell(v, `${letters(c)}${r + 1}`)).join('')}</row>`,
        )
        .join('') +
      '</sheetData><mergeCells count="1"><mergeCell ref="A1:C1"/></mergeCells></worksheet>',
  );
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rns = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const workbook =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="${ns}" xmlns:r="${rns}">` +
    `<workbookPr${opts.date1904 ? ' date1904="1"' : ''}/><sheets>` +
    sheets
      .map(
        (s, i) =>
          `<sheet name="${esc(s.name)}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`,
      )
      .join('') +
    '</sheets></workbook>';
  const pkgRel = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const rels =
    `<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="${pkgRel}">` +
    sheets
      .map(
        (_s, i) =>
          `<Relationship Id="rId${i + 1}" Type="${rns}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
      )
      .join('') +
    `<Relationship Id="rIdS" Type="${rns}/sharedStrings" Target="sharedStrings.xml"/>` +
    `<Relationship Id="rIdY" Type="${rns}/styles" Target="styles.xml"/>` +
    `<Relationship Id="rIdX" Type="${rns}/externalLink" Target="file:///C:/x.xlsx" TargetMode="External"/>` +
    '</Relationships>';
  const styles =
    `<?xml version="1.0" encoding="UTF-8"?>\n<styleSheet xmlns="${ns}">` +
    '<numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy;@"/></numFmts>' +
    '<cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/></cellXfs>' +
    '</styleSheet>';
  // Shared strings last: the sheets above fill `strings`.
  const sst =
    `<?xml version="1.0" encoding="UTF-8"?>\n<sst xmlns="${ns}" count="${strings.length}">` +
    strings.map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('') +
    '</sst>';
  return zipEntries([
    {
      name: '[Content_Types].xml',
      data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    },
    {
      name: '_rels/.rels',
      data:
        `<?xml version="1.0"?><Relationships xmlns="${pkgRel}">` +
        `<Relationship Id="rId2" Type="${pkgRel}/metadata/core-properties" Target="docProps/core.xml"/>` +
        `<Relationship Id="rId1" Type="${rns}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    { name: 'docProps/core.xml', data: '<?xml version="1.0"?><coreProperties/>' },
    { name: 'xl/workbook.xml', data: workbook },
    { name: 'xl/_rels/workbook.xml.rels', data: rels },
    ...sheetXml.map((data, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data })),
    { name: 'xl/styles.xml', data: styles },
    { name: 'xl/sharedStrings.xml', data: sst },
    { name: 'xl/media/image1.png', data: new Uint8Array([137, 80, 78, 71]), deflate: false },
  ]);
}
