import { describe, expect, it } from 'vitest';
import { buildXlsx, zipEntries } from './testing';
import {
  type CellValue,
  cellText,
  columnLetters,
  isDateFormat,
  numberText,
  parseCellRef,
  readXlsx,
  resolveTarget,
  serialToDate,
  XlsxError,
} from './xlsx';

const texts = (rows: (CellValue | null)[][]) => rows.map((r) => r.map(cellText));

describe('readXlsx', () => {
  it('reads every kind of cell value; formulas give their saved value', async () => {
    const wb = await readXlsx(
      await buildXlsx([
        {
          name: 'Vulnerabilities',
          rows: [
            ['Title', null, null],
            [],
            ['Reference', 'Score', 'Fixed', 'Date', 'Lookup', 'Formula', 'Inline'],
            [
              'VLN.05a',
              3.6399999999999997,
              true,
              { date: 46357 },
              { error: '#N/A' },
              { formulaText: 'a & b' },
              { inline: 'x < y' },
            ],
          ],
        },
      ]),
    );
    const [sheet] = wb.sheets;
    expect(sheet?.name).toBe('Vulnerabilities');
    expect(sheet?.rows[1]).toEqual([]);
    expect(texts(sheet?.rows.slice(2) ?? [])).toEqual([
      ['Reference', 'Score', 'Fixed', 'Date', 'Lookup', 'Formula', 'Inline'],
      ['VLN.05a', '3.64', 'TRUE', '2026-12-01', '#N/A', 'a & b', 'x < y'],
    ]);
    const row = sheet?.rows[3] ?? [];
    expect(row[1]).toEqual({ kind: 'number', value: 3.6399999999999997, text: '3.64' });
    expect(row[2]).toMatchObject({ kind: 'bool', value: true });
    expect(row[3]).toEqual({ kind: 'date', text: '2026-12-01' });
    expect(row[4]).toEqual({ kind: 'error', text: '#N/A' });
  });

  it('keeps sheets in workbook order with their hidden state, and skips empty cells', async () => {
    const wb = await readXlsx(
      await buildXlsx([
        { name: 'Summary', rows: [[null, 'Client', null, 'ACME']] },
        { name: 'Scales', hidden: true, rows: [['1', 'Rare']] },
      ]),
    );
    expect(wb.sheets.map((s) => [s.name, s.hidden])).toEqual([
      ['Summary', false],
      ['Scales', true],
    ]);
    expect(wb.sheets[0]?.rows[0]).toEqual([
      null,
      { kind: 'text', text: 'Client' },
      null,
      { kind: 'text', text: 'ACME' },
    ]);
  });

  it('reads custom date formats and the 1904 date system', async () => {
    const wb = await readXlsx(
      await buildXlsx(
        [
          {
            name: 'S',
            rows: [
              [
                { date: 44927, style: 2 },
                { date: 0.5, style: 0 },
              ],
            ],
          },
        ],
        {
          date1904: true,
        },
      ),
    );
    expect(texts(wb.sheets[0]?.rows ?? [])).toEqual([['2027-01-02', '0.5']]);
  });

  it('refuses files that are not workbooks, with a message for the user', async () => {
    await expect(readXlsx(new TextEncoder().encode('a,b\n1,2'))).rejects.toThrow(XlsxError);
    const docx = await zipEntries([{ name: 'word/document.xml', data: '<document/>' }]);
    await expect(readXlsx(docx)).rejects.toThrow('not an Excel workbook');
    const broken = await zipEntries([{ name: 'xl/workbook.xml', data: '<workbook><sheets>' }]);
    await expect(readXlsx(broken)).rejects.toThrow('damaged');
  });

  it('refuses a cell far beyond the column limit', async () => {
    const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const archive = await zipEntries([
      {
        name: 'xl/workbook.xml',
        data: `<workbook xmlns="${ns}" xmlns:r="r"><sheets><sheet name="S" r:id="rId1"/></sheets></workbook>`,
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        data: '<Relationships><Relationship Id="rId1" Type="x/worksheet" Target="worksheets/s.xml"/></Relationships>',
      },
      {
        name: 'xl/worksheets/s.xml',
        data: `<worksheet xmlns="${ns}"><sheetData><row r="1"><c r="ZZZ1"><v>1</v></c></row></sheetData></worksheet>`,
      },
    ]);
    await expect(readXlsx(archive)).rejects.toThrow('columns');
  });
});

describe('helpers', () => {
  it('converts cell references and column letters', () => {
    expect(parseCellRef('B3')).toEqual({ row: 2, col: 1 });
    expect(parseCellRef('AA10')).toEqual({ row: 9, col: 26 });
    expect(parseCellRef('A0')).toBeNull();
    expect(parseCellRef('b3')).toBeNull();
    expect([0, 25, 26, 701, 702].map(columnLetters)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA']);
  });

  it('formats numbers and dates like Excel', () => {
    expect(numberText(0.21999999999999997)).toBe('0.22');
    expect(numberText(8.16)).toBe('8.16');
    expect(serialToDate(1)).toBe('1900-01-01');
    expect(serialToDate(61)).toBe('1900-03-01');
    expect(serialToDate(46357.75)).toBe('2026-12-01 18:00');
    expect(serialToDate(-1)).toBeNull();
    expect(isDateFormat('dd/mm/yyyy;@')).toBe(true);
    expect(isDateFormat('[$-409]d-mmm-yy')).toBe(true);
    expect(isDateFormat('0.00 "days"')).toBe(false);
    expect(isDateFormat('hh:mm')).toBe(false);
  });

  it('resolves relationship targets', () => {
    expect(resolveTarget('xl/workbook.xml', 'worksheets/sheet1.xml')).toBe(
      'xl/worksheets/sheet1.xml',
    );
    expect(resolveTarget('xl/workbook.xml', '/xl/worksheets/a.xml')).toBe('xl/worksheets/a.xml');
    expect(resolveTarget('xl/worksheets/s.xml', '../sharedStrings.xml')).toBe(
      'xl/sharedStrings.xml',
    );
    expect(resolveTarget('', 'xl/workbook.xml')).toBe('xl/workbook.xml');
  });
});
