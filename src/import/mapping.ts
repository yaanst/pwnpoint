import { type CellValue, cellText, type Sheet, type Workbook } from './xlsx';

/**
 * What each sheet of an imported workbook holds and what each column means: PwnPoint's
 * suggestions, which the user reviews and corrects in the import dialog. Pure.
 */

export type SheetRole =
  'findings' | 'scenarios' | 'recommendations' | 'links' | 'summary' | 'ignore';

export const ROLE_NAMES: Record<SheetRole, string> = {
  findings: 'Vulnerabilities',
  scenarios: 'Attack scenarios',
  recommendations: 'Recommendations',
  links: 'Links (scenario ↔ vulnerability ↔ recommendation)',
  summary: 'Assessment details (Report page)',
  ignore: '— Ignore —',
};

/** The fields a column can fill, per role. The summary sheet has labels, not columns. */
export const FIELDS = {
  findings: {
    ref: 'Reference',
    title: 'Title',
    description: 'Description',
    category: 'Category',
    assets: 'Affected assets',
    impact: 'Impact (text)',
    severity: 'Severity (compared with the CVSS score)',
    vector: 'CVSS vector',
    AV: 'CVSS: Attack vector (AV)',
    AC: 'CVSS: Attack complexity (AC)',
    PR: 'CVSS: Privileges required (PR)',
    UI: 'CVSS: User interaction (UI)',
    S: 'CVSS: Scope (S)',
    C: 'CVSS: Confidentiality (C)',
    I: 'CVSS: Integrity (I)',
    A: 'CVSS: Availability (A)',
  },
  scenarios: {
    ref: 'Reference',
    title: 'Title',
    context: 'Description',
    start: 'Starting position',
    goal: 'Goal',
    exploitability: 'Exploitability (1–5 or Rare … Very likely)',
    exploitabilityRationale: 'Exploitability rationale',
    impact: 'Impact (1–5 or Negligible … Very significant)',
    impactRationale: 'Impact rationale',
  },
  recommendations: {
    ref: 'Reference',
    title: 'Title',
    description: 'Description',
    category: 'Category',
    complexity: 'Complexity (1–3)',
    workload: 'Workload (1–3)',
    cost: 'Cost (1–3 or Low, Medium, High)',
    priority: 'Priority (1–3)',
  },
  links: {
    finding: 'Vulnerability reference',
    scenario: 'Scenario reference',
    recommendation: 'Recommendation reference',
  },
  summary: {},
  ignore: {},
} as const satisfies Record<SheetRole, Record<string, string>>;

export type FieldOf<R extends SheetRole> = keyof (typeof FIELDS)[R] & string;

export interface SheetMapping {
  sheet: string;
  role: SheetRole;
  /** 0-based row holding the headers; data starts on the next row. */
  headerRow: number;
  /** Column index → field ('' = ignored). */
  columns: string[];
}

export interface ImportMapping {
  sheets: SheetMapping[];
  /** Keep the file's references and categories (default), or let PwnPoint number everything. */
  keepRefs: boolean;
}

/** Lower case, accents and punctuation removed, spaces collapsed: "Lead Auditor " → "lead auditor". */
export const normalize = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Header words (normalized, EN and FR) → field, per role. Checked in order: first match wins. */
const HEADER_HINTS: { [R in SheetRole]?: [RegExp, FieldOf<R>][] } = {
  findings: [
    [/^(ref|reference|id|vuln id|vln|identifiant)$/, 'ref'],
    [/^(title|name|vulnerability|vulnerabilite|titre|nom)$/, 'title'],
    [/^(description|details|detail)$/, 'description'],
    [/^(category|categorie|domain|domaine)$/, 'category'],
    [/^(assets?|affected assets?|actifs?|perimetre|hosts?|targets?)$/, 'assets'],
    [/^(severity|severite|criticity|criticite|risk|risque)$/, 'severity'],
    [/^(cvss( 3 1)?( vector)?|vector|vecteur( cvss)?)$/, 'vector'],
    [/^(av|attack vector)$/, 'AV'],
    [/^(ac|attack complexity)$/, 'AC'],
    [/^(pr|privileges required)$/, 'PR'],
    [/^(ui|user interaction)$/, 'UI'],
    [/^(s|scope cvss|cvss scope)$/, 'S'],
    [/^(c|confidentiality|confidentialite)$/, 'C'],
    [/^(i|integrity|integrite)$/, 'I'],
    [/^(a|availability|disponibilite)$/, 'A'],
  ],
  scenarios: [
    [/^(ref|reference|id|risk id|identifiant)$/, 'ref'],
    [/^(title|name|scenario|risk|risk scenario|titre|nom|risque)$/, 'title'],
    [/^(description|details|context|contexte)$/, 'context'],
    [/^(start|starting position|prerequisites?|position de depart|prerequis)$/, 'start'],
    [/^(goal|objective|objectif|but)$/, 'goal'],
    [
      /^(exploitability|likelihood|probability|exploitabilite|vraisemblance|probabilite)$/,
      'exploitability',
    ],
    [
      /^(exploitability|likelihood|exploitabilite|vraisemblance) (rationale|justification)$/,
      'exploitabilityRationale',
    ],
    [/^(impact|impacts)$/, 'impact'],
    [/^(impact) (rationale|justification)$/, 'impactRationale'],
  ],
  recommendations: [
    [/^(ref|reference|id|reco id|identifiant)$/, 'ref'],
    [/^(title|name|recommendation|recommandation|titre|nom)$/, 'title'],
    [/^(description|details)$/, 'description'],
    [/^(category|categorie|domain|domaine)$/, 'category'],
    [/^(complexity|complexite)$/, 'complexity'],
    [/^(workload|effort|charge)$/, 'workload'],
    [/^(cost|cout)$/, 'cost'],
    [/^(priority|priorite)$/, 'priority'],
  ],
};

/** Sheet names and the role they suggest. */
const NAME_HINTS: [RegExp, SheetRole][] = [
  [/(mapping|links?|matrix|matrice|liens?|correspondance)/, 'links'],
  [/(vuln|finding|constat|faille)/, 'findings'],
  [/(scenario|risk|risque)/, 'scenarios'],
  [/(recomm|remediation|action plan|plan d action)/, 'recommendations'],
  [/(summary|synthese|resume|overview|audit info)/, 'summary'],
];

const rowTexts = (sheet: Sheet, r: number): string[] =>
  (sheet.rows[r] ?? []).map((c) => normalize(cellText(c)));

/** How many cells of the row read as headers of `role`. */
function headerScore(texts: string[], role: SheetRole): number {
  const hints = (HEADER_HINTS[role] ?? []) as [RegExp, string][];
  return texts.filter((t) => t && hints.some(([re]) => re.test(t))).length;
}

/** Column values below the header, as text, skipping empty cells (a sample for the dialog). */
export function columnValues(sheet: Sheet, headerRow: number, col: number, max = 50): string[] {
  const out: string[] = [];
  for (let r = headerRow + 1; r < sheet.rows.length && out.length < max; r++) {
    const t = cellText(sheet.rows[r]?.[col]).trim();
    if (t) out.push(t);
  }
  return out;
}

const REF_PREFIX: Record<string, 'finding' | 'scenario' | 'recommendation'> = {
  vln: 'finding',
  vuln: 'finding',
  scn: 'scenario',
  sc: 'scenario',
  rec: 'recommendation',
  reco: 'recommendation',
};

/** What a column of references points to, from its values (VLN.01 → finding, REC01 → …). */
function refKind(values: string[]): 'finding' | 'scenario' | 'recommendation' | null {
  const counts = new Map<string, number>();
  for (const v of values) {
    const prefix = /^([a-z]+)[\s.\-_]?[0-9]/i.exec(v)?.[1]?.toLowerCase();
    const kind = prefix ? REF_PREFIX[prefix] : undefined;
    if (kind) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const best = [...counts].sort((a, b) => b[1] - a[1])[0];
  return best && best[1] * 2 >= values.length ? (best[0] as 'finding') : null;
}

const isNumbers = (values: string[], min: number, max: number) =>
  values.length > 0 && values.every((v) => /^[0-9]+$/.test(v) && +v >= min && +v <= max);

/**
 * The column fields of a sheet with this role. Repeated headers (e.g. a text "Exploitability"
 * next to a numeric one) go to the column whose values fit best; the other is ignored.
 */
export function suggestColumns(sheet: Sheet, role: SheetRole, headerRow: number): string[] {
  const headers = rowTexts(sheet, headerRow);
  const width = Math.max(headers.length, ...sheet.rows.map((r) => r.length));
  const columns = Array.from({ length: width }, () => '');
  if (role === 'links') {
    for (let c = 0; c < width; c++) {
      if (!/^(ref|reference|id|identifiant)$/.test(headers[c] ?? '')) continue;
      const kind = refKind(columnValues(sheet, headerRow, c));
      if (kind && !columns.includes(kind)) columns[c] = kind;
    }
    return columns;
  }
  const hints = (HEADER_HINTS[role] ?? []) as [RegExp, string][];
  const candidates = new Map<string, number[]>();
  headers.forEach((h, c) => {
    const field = hints.find(([re]) => re.test(h))?.[1];
    if (field) candidates.set(field, [...(candidates.get(field) ?? []), c]);
  });
  // A vulnerability's description is optional in PwnPoint and its title is not: a findings sheet
  // without a title column (a "Description" holding the whole finding) fills the title with it.
  const description = candidates.get('description');
  if (role === 'findings' && !candidates.has('title') && description) {
    candidates.delete('description');
    candidates.set('title', description);
  }
  for (const [field, cols] of candidates) {
    let pick = cols[0] as number;
    if (cols.length > 1) {
      // Prefer the numeric column for scores (1–5 / 1–3) when a text twin exists.
      const numeric = cols.find((c) => isNumbers(columnValues(sheet, headerRow, c), 1, 5));
      if (numeric !== undefined) pick = numeric;
    }
    columns[pick] = field;
  }
  return columns;
}

/** The 0-based header row: the row in the first 10 that reads most like headers. */
export function findHeaderRow(sheet: Sheet, role: SheetRole): number {
  let best = 0;
  let bestScore = -1;
  for (let r = 0; r < Math.min(10, sheet.rows.length); r++) {
    const texts = rowTexts(sheet, r);
    const score =
      role === 'links'
        ? texts.filter((t) => /^(ref|reference|id)$/.test(t)).length * 2 +
          headerScore(texts, 'findings')
        : headerScore(texts, role);
    if (score > bestScore) {
      best = r;
      bestScore = score;
    }
  }
  return best;
}

/** Labels of the summary sheet (normalized) → mission detail. */
export const SUMMARY_LABELS: [
  RegExp,
  (
    | 'dates'
    | 'leadAuditor'
    | 'auditors'
    | 'client'
    | 'product'
    | 'auditType'
    | 'scope'
    | 'infraType'
    | 'comments'
    | 'version'
  ),
][] = [
  [/^(assessment date|audit date|dates?|date de l audit|periode)$/, 'dates'],
  [/^(lead auditor|auditeur principal|chef de mission|lead)$/, 'leadAuditor'],
  [/^(auditors?|auditeurs?|team|equipe)$/, 'auditors'],
  [/^(client|customer)$/, 'client'],
  [/^(product|system|produit|systeme|application)$/, 'product'],
  [/^(assessment type|audit type|type d audit|type)$/, 'auditType'],
  [/^(scope|perimetre)$/, 'scope'],
  [/^(infrastructure type|infra type|type d infrastructure)$/, 'infraType'],
  [/^(comments?|commentaires?|remarks?)$/, 'comments'],
  [/^(report version|version du rapport)$/, 'version'],
];

/** The role a sheet most likely has, from its name, then its headers. */
export function suggestRole(sheet: Sheet): SheetRole {
  const name = normalize(sheet.name);
  const byName = NAME_HINTS.find(([re]) => re.test(name))?.[1];
  if (byName) return byName;
  const scores = (['findings', 'scenarios', 'recommendations'] as const).map((role) => {
    const r = findHeaderRow(sheet, role);
    return [role, headerScore(rowTexts(sheet, r), role)] as const;
  });
  const best = [...scores].sort((a, b) => b[1] - a[1])[0];
  if (best && best[1] >= 3) return best[0];
  const labels = sheet.rows
    .slice(0, 30)
    .flat()
    .filter((c) => SUMMARY_LABELS.some(([re]) => re.test(normalize(cellText(c))))).length;
  return labels >= 3 ? 'summary' : 'ignore';
}

/** PwnPoint's suggestion for the whole workbook. Only one sheet per role (the first). */
export function suggestMapping(workbook: Workbook): ImportMapping {
  const used = new Set<SheetRole>();
  const sheets = workbook.sheets.map((sheet): SheetMapping => {
    let role = sheet.hidden ? 'ignore' : suggestRole(sheet);
    if (role !== 'ignore' && used.has(role)) role = 'ignore';
    used.add(role);
    return mappingFor(sheet, role);
  });
  return { sheets, keepRefs: true };
}

/** A sheet's mapping for a role: its header row and suggested columns. */
export function mappingFor(sheet: Sheet, role: SheetRole): SheetMapping {
  if (role === 'ignore' || role === 'summary') {
    return { sheet: sheet.name, role, headerRow: 0, columns: [] };
  }
  const headerRow = findHeaderRow(sheet, role);
  return { sheet: sheet.name, role, headerRow, columns: suggestColumns(sheet, role, headerRow) };
}

/** Cell helper for the builders: trimmed text, '' for empty and for Excel errors. */
export const valueText = (c: CellValue | null | undefined): string =>
  c && c.kind !== 'error' ? c.text.trim() : '';
