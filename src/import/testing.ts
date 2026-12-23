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

/**
 * A made-up workbook laid out like a common technical-summary template: a summary sheet with
 * labels, findings with CVSS metric columns (headers on row 3), recommendations, scenarios
 * (text and numeric ratings side by side) and a mapping sheet with three "Reference" columns.
 */
export function templateSheets(): TestSheet[] {
  const N = null;
  return [
    {
      name: 'Summary',
      rows: [
        [N, 'Security assessment'],
        [N, 'Assessment date', N, 'from', { date: 46357, style: 2 }, 'to', '12/12/2026'],
        [N, 'Lead Auditor', N, 'Alice Martin'],
        [N, 'Auditor', N, 'Bob Lee, Chloé Dubois'],
        [N, 'Client', N, 'Example Corp'],
        [N, 'Assessment type', N, 'Internal penetration test'],
        [N, 'Scope', N, 'Head office network', 'Code', 'X1'],
        [N, 'Infrastructure type', N, 'On-premises'],
        [N, 'Comments', N, 'Tests run from the guest VLAN.'],
        [N, 'Global security status', 'Improvements required'],
      ],
    },
    {
      name: 'Vulnerabilities',
      rows: [
        [N, 'Example - Identified vulnerabilities'],
        [N, N, N, N, N, N, N, N, N, 'Exploitability', N, N, N, 'Impact'],
        [
          N,
          'Category',
          'Scope',
          'Description',
          'Reference',
          'Severity',
          'CVSS 3.1 / Base Score',
          'Impact Sub-Score (ISS)',
          'Impact',
          'Exploitability',
          'AV',
          'AC',
          'PR',
          'UI',
          'C',
          'I',
          'A',
          'S',
        ],
        [
          N,
          'Governance',
          'Infrastructure',
          'No documented patch process.',
          'VLN.01',
          'Uncompliant',
          0,
          0,
          -0.2,
          2.8,
          'N',
          'L',
          'L',
          'N',
          'N',
          'N',
          'N',
          'C',
        ],
        [
          N,
          'Network Security',
          'Infrastructure',
          'Database reachable from the user VLAN.',
          'VLN.02',
          'High',
          8.5,
          0.66,
          4.7,
          2.8,
          'N',
          'L',
          'L',
          'N',
          'H',
          'L',
          'N',
          'C',
        ],
        [
          N,
          'Identity & Access Management',
          'Infrastructure',
          'Anonymous LDAP bind.',
          'VLN.05a',
          'Low',
          5.3,
          0.22,
          1.4,
          3.9,
          'N',
          'L',
          'N',
          'N',
          'L',
          'N',
          'N',
          'U',
        ],
        [
          N,
          'Identity & Access Management',
          'Infrastructure',
          'Admin console without MFA.',
          'VLN.05b',
          'Medium',
          5.3,
          0.22,
          1.4,
          3.9,
          'N',
          'L',
          'N',
          'N',
          'L',
          'N',
          'N',
          'X',
        ],
        [],
        [N, N, N, N, N, 'Total', 4],
      ],
    },
    {
      name: 'Recommendations',
      rows: [
        [N, 'Example - Proposed remediation plan'],
        [
          N,
          'Name',
          'Description',
          'Reference',
          'Category',
          'Complexity',
          'Workload',
          'Cost',
          'Priority',
          'Classification',
          'Owner',
          'Status',
        ],
        [
          N,
          'Network segmentation',
          'Filter access to the database VLAN.',
          'REC01',
          'Network Security',
          3,
          3,
          2,
          3,
          'Heavy project',
          'Network',
          'Open',
        ],
        [
          N,
          'Disable anonymous bind',
          'Require authentication on LDAP.',
          'REC02',
          'Identity & Access Management',
          1,
          1,
          'Low',
          'Urgent',
          'Side action',
          'IT',
          'Open',
        ],
        [
          N,
          'Document processes',
          'Write and own the patch process.',
          'REC03',
          'Governance',
          2,
          2,
          1,
          3,
          'Quick win',
          'IT',
          'Open',
        ],
      ],
    },
    {
      name: 'Scenarios',
      rows: [
        [N, 'Example - Identified attack scenarios'],
        [
          N,
          'Name',
          'Description',
          'Reference',
          'Exploitability',
          'Exploitability',
          'Exploitability rationale',
          'Impact',
          'Impact',
          'Impact rationale',
          'Severity',
        ],
        [
          N,
          'Compromise of the databases',
          'Prerequisites: access to the user VLAN.',
          'SCN.01',
          'Possible',
          3,
          'Reachable without filtering.',
          'Significant',
          4,
          'Data theft.',
          'Major',
        ],
        [
          N,
          'Unmanaged compromise',
          'Prerequisites: none.',
          'SCN.02',
          'Likely',
          4,
          'Confirmed by the client.',
          'Negligible',
          1,
          'No direct impact.',
          'Moderate',
        ],
        [N, N, N, N, 'Rare', N, N, 'Very significant', 5, N, 'Major'],
      ],
    },
    {
      name: 'Mapping',
      rows: [
        [N, 'Example - Vulnerabilities, scenarios and recommendations'],
        [
          N,
          'Reference',
          'Vulnerability',
          'Exploitability',
          'Impact',
          'Severity',
          'Reference',
          'Scenario',
          'Exploitability',
          'Exploitability',
          'Impact',
          'Impact',
          'Severity',
          'Reference',
          'Recommendation',
          'Status',
          'Complexity',
          'Workload',
          'Cost',
          'Priority',
        ],
        [
          N,
          { error: '#N/A' },
          'No documented patch process.',
          N,
          N,
          N,
          'SCN.02',
          'Unmanaged',
          N,
          N,
          N,
          N,
          N,
          'REC03',
          'Document processes',
        ],
        [
          N,
          'VLN.02',
          'Database reachable',
          2.8,
          4.7,
          'High',
          'SCN.01',
          'Compromise',
          'Possible',
          3,
          'Significant',
          4,
          'Major',
          'REC01',
          'Network segmentation',
        ],
        [
          N,
          'VLN.05a',
          'Anonymous LDAP bind',
          3.9,
          1.4,
          'Medium',
          'SCN.01',
          'Compromise',
          'Possible',
          3,
          'Significant',
          4,
          'Major',
          'REC02',
          'Disable anonymous bind',
        ],
        [
          N,
          'VLN.05b',
          'Admin console',
          3.9,
          1.4,
          'Medium',
          'SCN.01',
          'Compromise',
          'Possible',
          3,
          'Significant',
          4,
          'Major',
          'REC02',
          'Disable anonymous bind',
        ],
        [N, 'VLN.09', 'Unknown', N, N, N, 'SCN.01'],
        [N, 'VLN.01', 'No documented patch process.', N, N, N, { error: '#N/A' }],
      ],
    },
    {
      name: 'Scales',
      rows: [
        ['Global security status scale'],
        ['Status', N, 'Description'],
        ['Satisfactory', N, 'No or only minor attack scenarios identified'],
      ],
    },
    { name: 'Categories', rows: [['Risk management'], ['ID', 'Categories'], [1, 'Governance']] },
  ];
}

/** A made-up Nessus export: three plugins over two hosts of the documentation network. */
export const NESSUS_SAMPLE = `<?xml version="1.0" ?>
<NessusClientData_v2>
<Policy><policyName>Basic</policyName></Policy>
<Report name="Internal" xmlns:cm="http://www.nessus.org/cm">
<ReportHost name="192.0.2.10"><HostProperties><tag name="host-ip">192.0.2.10</tag></HostProperties>
<ReportItem port="0" svc_name="general" protocol="tcp" severity="0" pluginID="10180" pluginName="Ping Test" pluginFamily="Port scanners">
<description>The host answers.</description><solution>n/a</solution><risk_factor>None</risk_factor>
</ReportItem>
<ReportItem port="8080" svc_name="www" protocol="tcp" severity="4" pluginID="900001" pluginName="Example Server &lt; 2.4.9 RCE" pluginFamily="Web Servers">
<cve>CVE-2099-0001</cve>
<cvss3_vector>CVSS:3.0/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H</cvss3_vector>
<description>The remote server is older than 2.4.9 &amp; lets
anyone run code.</description>
<see_also>https://vendor.example/advisory</see_also>
<solution>Upgrade to version 2.4.9 or later.</solution>
<plugin_output>Installed version : 2.4.1</plugin_output>
</ReportItem>
<ReportItem port="443" svc_name="www" protocol="tcp" severity="2" pluginID="900002" pluginName="TLS Version 1.0 Detected" pluginFamily="Service detection">
<cvss_base_score>5.0</cvss_base_score>
<description>The service accepts TLS 1.0.</description>
<solution>Enable TLS 1.2 and 1.3, and disable TLS 1.0.</solution>
</ReportItem>
</ReportHost>
<ReportHost name="192.0.2.11">
<ReportItem port="443" svc_name="www" protocol="tcp" severity="2" pluginID="900002" pluginName="TLS Version 1.0 Detected" pluginFamily="Service detection">
<description>The service accepts TLS 1.0.</description>
<plugin_output>TLSv1 is enabled</plugin_output>
</ReportItem>
</ReportHost>
</Report>
</NessusClientData_v2>`;

const burpIssue = (o: {
  type: string;
  name: string;
  severity: string;
  location: string;
  extra?: string;
}) => `<issue>
<serialNumber>1</serialNumber><type>${o.type}</type><name><![CDATA[${o.name}]]></name>
<host ip="192.0.2.20">https://shop.example</host><path><![CDATA[/x]]></path>
<location><![CDATA[${o.location}]]></location>
<severity>${o.severity}</severity><confidence>Certain</confidence>${o.extra ?? ''}
</issue>`;

/** A made-up Burp Suite export, with the document type the real ones declare. */
export const BURP_SAMPLE = `<?xml version="1.0"?>
<!DOCTYPE issues [
<!ELEMENT issues (issue*)>
<!ATTLIST issues burpVersion CDATA "">
<!ELEMENT issue (serialNumber, type, name)>
]>
<issues burpVersion="2099.1" exportTime="Mon Jan 01 00:00:00 UTC 2099">
${burpIssue({ type: '5243392', name: 'Cookie without HttpOnly flag set', severity: 'Low', location: '/' })}
${burpIssue({
  type: '1049088',
  name: 'SQL injection',
  severity: 'High',
  location: '/login [user parameter]',
  extra: `<issueBackground><![CDATA[<p>User input is put in a query.</p>]]></issueBackground>
<remediationBackground><![CDATA[<p>Use <b>parameterized queries</b> everywhere.</p>]]></remediationBackground>
<references><![CDATA[<ul><li><a href="https://portswigger.example/sql">SQL</a></li></ul>]]></references>
<vulnerabilityClassifications><![CDATA[<ul><li><a href="https://cwe.example/89">CWE-89: SQL Injection</a></li></ul>]]></vulnerabilityClassifications>
<issueDetail><![CDATA[The <b>user</b> parameter appears to be vulnerable.]]></issueDetail>`,
})}
${burpIssue({ type: '1049088', name: 'SQL injection', severity: 'High', location: '/search [q parameter]' })}
${burpIssue({ type: '7', name: 'Not a problem', severity: 'False positive', location: '/' })}
</issues>`;
