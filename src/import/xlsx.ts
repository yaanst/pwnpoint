import { unzip, UnzipError } from './unzip';
import {
  attrLocal,
  childNamed,
  childrenNamed,
  parseXml,
  textOf,
  XmlError,
  type XmlElement,
} from './xml';

/**
 * Reads the values of an Excel workbook (.xlsx): every sheet as rows of cells. Formulas are never
 * evaluated: a formula cell gives the value Excel saved with it. Dates come out as ISO text. The
 * file is untrusted: sizes are bounded and anything unexpected is refused with a message.
 */

export type CellValue =
  | { kind: 'text'; text: string }
  | { kind: 'number'; value: number; text: string }
  | { kind: 'bool'; value: boolean; text: string }
  /** `text`: YYYY-MM-DD, with " HH:MM" when the cell has a time. */
  | { kind: 'date'; text: string }
  /** `text`: the Excel error, e.g. "#N/A". */
  | { kind: 'error'; text: string };

export interface Sheet {
  name: string;
  hidden: boolean;
  /** rows[r][c], 0-based (row 1 of Excel is rows[0]); empty cells are null. */
  rows: (CellValue | null)[][];
}

export interface Workbook {
  sheets: Sheet[];
}

export class XlsxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XlsxError';
  }
}

export const MAX_XLSX_BYTES = 50 * 1024 * 1024;
export const MAX_ROWS = 100_000;
export const MAX_COLUMNS = 1_000;
export const MAX_CELLS = 2_000_000;
const MAX_SHEETS = 200;

const fail = (why: string): never => {
  throw new XlsxError(why);
};

/** "B3" → { row: 2, col: 1 } (0-based). */
export function parseCellRef(ref: string): { row: number; col: number } | null {
  const m = /^([A-Z]{1,3})([0-9]{1,7})$/.exec(ref);
  if (!m?.[1] || !m[2]) return null;
  let col = 0;
  for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
  const row = Number(m[2]);
  return row >= 1 ? { row: row - 1, col: col - 1 } : null;
}

/** 0-based column index → Excel letters (0 → A, 27 → AB). */
export function columnLetters(col: number): string {
  let n = col + 1;
  let out = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** Number as Excel shows it in General format, without binary noise (3.6399999999999997 → 3.64). */
export const numberText = (n: number): string => String(Number(n.toPrecision(15)));

const BUILTIN_DATE_FORMATS = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51,
  52, 53, 54, 55, 56, 57, 58,
]);

/** True when a number format shows a date (has day or year; time-only formats stay numbers). */
export function isDateFormat(code: string): boolean {
  const bare = code
    .replace(/"[^"]*"/g, '')
    .replace(/\\./g, '')
    .replace(/\[[^\]]*\]/g, '')
    .split(';')[0]
    ?.toLowerCase();
  return !!bare && /[dy]/.test(bare) && !/^general$/.test(bare);
}

/** Excel serial date → "YYYY-MM-DD" (and " HH:MM" when it has a time). */
export function serialToDate(serial: number, date1904 = false): string | null {
  if (!Number.isFinite(serial) || serial < 0 || serial > 2_958_465) return null;
  // 1900 system: serial 1 is 1900-01-01, with Excel's phantom 1900-02-29 (serial 60).
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, serial < 61 ? 31 : 30);
  const ms = Math.round((serial * 86_400_000 + epoch) / 60_000) * 60_000;
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const time = d.getUTCHours() || d.getUTCMinutes();
  return time ? `${day} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` : day;
}

const utf8 = new TextDecoder('utf-8', { fatal: true });

function xmlOf(files: Map<string, Uint8Array>, path: string): XmlElement | null {
  const bytes = files.get(path);
  if (!bytes) return null;
  let text = '';
  try {
    text = utf8.decode(bytes);
  } catch {
    fail(`Part ${path} is not valid UTF-8.`);
  }
  return parseXml(text);
}

/** Resolves a relationship target against the folder of the part that points to it. */
export function resolveTarget(fromPart: string, target: string): string {
  const parts = target.startsWith('/') ? [] : fromPart.split('/').slice(0, -1);
  for (const p of target.replace(/^\//, '').split('/')) {
    if (p === '..') parts.pop();
    else if (p && p !== '.') parts.push(p);
  }
  return parts.join('/');
}

interface Rel {
  target: string;
  /** The relationship type's last segment, e.g. "worksheet", "officeDocument". */
  type: string;
}

/** Relationship id → target part and type, for the part at `partPath`. */
function relationships(files: Map<string, Uint8Array>, partPath: string): Map<string, Rel> {
  const dir = partPath.split('/').slice(0, -1).join('/');
  const file = partPath.split('/').at(-1) ?? '';
  const rels = xmlOf(files, `${dir ? `${dir}/` : ''}_rels/${file}.rels`);
  const map = new Map<string, Rel>();
  if (!rels) return map;
  for (const r of childrenNamed(rels, 'Relationship')) {
    const id = r.attrs.Id;
    const target = r.attrs.Target;
    if (id && target && r.attrs.TargetMode !== 'External') {
      const type = (r.attrs.Type ?? '').split('/').at(-1) ?? '';
      map.set(id, { target: resolveTarget(partPath, target), type });
    }
  }
  return map;
}

/** Text of a shared string or inline string: rich text runs joined, phonetic hints (rPh) left out. */
const richText = (si: XmlElement): string =>
  si.children
    .map((c) => {
      if (typeof c === 'string') return '';
      if (c.local === 't') return textOf(c);
      const t = c.local === 'r' ? childNamed(c, 't') : undefined;
      return t ? textOf(t) : '';
    })
    .join('');

const sharedStrings = (root: XmlElement | null): string[] =>
  root ? childrenNamed(root, 'si').map(richText) : [];

/** Which cell styles (xf index) show dates. */
function dateStyles(root: XmlElement | null): Set<number> {
  const out = new Set<number>();
  if (!root) return out;
  const custom = new Map<number, string>();
  const numFmts = childNamed(root, 'numFmts');
  for (const f of numFmts ? childrenNamed(numFmts, 'numFmt') : []) {
    custom.set(Number(f.attrs.numFmtId), f.attrs.formatCode ?? '');
  }
  const xfs = childNamed(root, 'cellXfs');
  (xfs ? childrenNamed(xfs, 'xf') : []).forEach((xf, i) => {
    const id = Number(xf.attrs.numFmtId ?? 0);
    const code = custom.get(id);
    if (code !== undefined ? isDateFormat(code) : BUILTIN_DATE_FORMATS.has(id)) out.add(i);
  });
  return out;
}

interface Context {
  strings: string[];
  dates: Set<number>;
  date1904: boolean;
  cells: number;
}

function cellValue(c: XmlElement, ctx: Context): CellValue | null {
  const t = c.attrs.t ?? 'n';
  const v = childNamed(c, 'v');
  const raw = v ? textOf(v) : '';
  switch (t) {
    case 's': {
      const s = ctx.strings[Number(raw)];
      if (s === undefined) return fail('A cell points to a missing shared string.');
      return s === '' ? null : { kind: 'text', text: s };
    }
    case 'inlineStr': {
      const is = childNamed(c, 'is');
      const s = is ? richText(is) : '';
      return s === '' ? null : { kind: 'text', text: s };
    }
    case 'str':
      return raw === '' ? null : { kind: 'text', text: raw };
    case 'b':
      return raw === ''
        ? null
        : { kind: 'bool', value: raw === '1', text: raw === '1' ? 'TRUE' : 'FALSE' };
    case 'e':
      return { kind: 'error', text: raw || '#VALUE!' };
    case 'd':
      return raw ? { kind: 'date', text: raw.slice(0, 16).replace('T', ' ') } : null;
    default: {
      if (raw.trim() === '') return null;
      const n = Number(raw);
      if (!Number.isFinite(n)) return { kind: 'text', text: raw };
      if (ctx.dates.has(Number(c.attrs.s ?? 0))) {
        const date = serialToDate(n, ctx.date1904);
        if (date) return { kind: 'date', text: date };
      }
      return { kind: 'number', value: n, text: numberText(n) };
    }
  }
}

/**
 * The cells of a sheet. Excel often writes empty rows and cells (formatting applied to whole
 * columns, down to row 1,048,576): they are skipped, and the row and column limits only apply
 * to cells that hold a value.
 */
function readSheet(root: XmlElement, ctx: Context, sheet: string): (CellValue | null)[][] {
  const data = childNamed(root, 'sheetData');
  const rows: (CellValue | null)[][] = [];
  let nextRow = 0;
  for (const row of data ? childrenNamed(data, 'row') : []) {
    const r = row.attrs.r ? Number(row.attrs.r) - 1 : nextRow;
    if (!Number.isInteger(r) || r < 0) fail('A row has a bad number.');
    nextRow = r + 1;
    let nextCol = 0;
    for (const c of childrenNamed(row, 'c')) {
      const ref = c.attrs.r ? parseCellRef(c.attrs.r) : { row: r, col: nextCol };
      if (!ref || ref.row !== r) fail('A cell has a bad reference.');
      const col = (ref as { col: number }).col;
      nextCol = col + 1;
      const value = cellValue(c, ctx);
      if (!value) continue;
      if (r >= MAX_ROWS || col >= MAX_COLUMNS) {
        fail(
          `Sheet "${sheet}": cell ${columnLetters(col)}${r + 1} holds a value, but PwnPoint reads ` +
            `only the first ${MAX_ROWS.toLocaleString('en')} rows and ${MAX_COLUMNS.toLocaleString('en')} ` +
            'columns. Clear that cell in Excel, or move the data up.',
        );
      }
      if (++ctx.cells > MAX_CELLS) fail('The workbook has too many cells.');
      while (rows.length <= r) rows.push([]);
      const line = rows[r] as (CellValue | null)[];
      while (line.length <= col) line.push(null);
      line[col] = value;
    }
  }
  return rows;
}

/** Reads every sheet of an .xlsx file. Throws XlsxError with a message for the user. */
export async function readXlsx(bytes: Uint8Array): Promise<Workbook> {
  if (bytes.length > MAX_XLSX_BYTES) fail('This file is larger than 50 MB.');
  try {
    const files = await unzip(
      bytes,
      // Only the XML parts: images, charts and drawings are never read.
      (name) =>
        /\.(xml|rels)$/.test(name) &&
        !/^xl\/(charts|drawings|media|theme|externalLinks|printerSettings|pivot\w*)\//.test(name),
    );
    const officeDoc = [...relationships(files, '').values()].find(
      (r) => r.type === 'officeDocument',
    )?.target;
    const workbookPath = officeDoc && files.has(officeDoc) ? officeDoc : 'xl/workbook.xml';
    const workbook = xmlOf(files, workbookPath);
    if (!workbook || workbook.local !== 'workbook') {
      return fail('This is not an Excel workbook (.xlsx). Save it as .xlsx in Excel first.');
    }
    const rels = relationships(files, workbookPath);
    // Shared strings and styles are found by name; relationship types vary between writers.
    const part = (type: string, fallback: string) =>
      [...rels.values()].find((r) => r.type === type)?.target ?? fallback;
    const ctx: Context = {
      strings: sharedStrings(xmlOf(files, part('sharedStrings', 'xl/sharedStrings.xml'))),
      dates: dateStyles(xmlOf(files, part('styles', 'xl/styles.xml'))),
      date1904: ['1', 'true'].includes(childNamed(workbook, 'workbookPr')?.attrs.date1904 ?? ''),
      cells: 0,
    };
    const list = childNamed(workbook, 'sheets');
    const entries = list ? childrenNamed(list, 'sheet') : [];
    if (entries.length > MAX_SHEETS) fail('The workbook has too many sheets.');
    const sheets: Sheet[] = [];
    for (const s of entries) {
      const target = rels.get(attrLocal(s, 'id') ?? '')?.target;
      const root = target ? xmlOf(files, target) : null;
      // Chart sheets and macro sheets have no cells: skip them.
      if (!root || root.local !== 'worksheet') continue;
      sheets.push({
        name: s.attrs.name ?? `Sheet ${sheets.length + 1}`,
        hidden: (s.attrs.state ?? 'visible') !== 'visible',
        rows: readSheet(root, ctx, s.attrs.name ?? `Sheet ${sheets.length + 1}`),
      });
    }
    if (!sheets.length) fail('The workbook has no sheets with cells.');
    return { sheets };
  } catch (e) {
    if (e instanceof XlsxError) throw e;
    if (e instanceof UnzipError) throw new XlsxError(e.message);
    if (e instanceof XmlError) throw new XlsxError(`The file is damaged: ${e.message}`);
    throw e;
  }
}

/** The text of a cell, '' when empty. */
export const cellText = (c: CellValue | null | undefined): string => c?.text ?? '';
