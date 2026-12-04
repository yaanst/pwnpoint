import {
  BASE_METRICS,
  type BaseMetrics,
  calculateBaseScore,
  METRIC_ORDER,
  type MetricKey,
  parseVector,
  type Severity,
  VECTOR_PREFIX,
} from '../cvss/cvss31';
import { type Category, CATEGORY_CODE, DEFAULTS } from '../findings/categories';
import { DEFAULT_CVSS } from '../findings/model';
import { cleanRef, refNumber } from '../findings/refs';
import { isScale3, type Scale3 } from '../recommendations/model';
import type { MissionDetails } from '../report/mission';
import type { Rating } from '../scenarios/rating';
import {
  type ImportMapping,
  normalize,
  type SheetMapping,
  SUMMARY_LABELS,
  valueText,
} from './mapping';
import { type CellValue, cellText, type Sheet, type Workbook } from './xlsx';

/**
 * Turns a workbook and its reviewed mapping into what the import will create: findings,
 * scenarios, recommendations, categories, links and report details, plus the problems the user
 * should check. Pure: the dialog shows the plan, the repository writes it.
 */

interface Planned {
  /** Matching key: the file's reference in lower case, or `row:<n>` without one. */
  key: string;
  /** The file's reference, kept when the mapping says so. */
  ref?: string;
  number: number;
  /** 1-based row in its sheet, for messages. */
  row: number;
}

export interface PlannedFinding extends Planned {
  title: string;
  description: string;
  impact: string;
  assets: string[];
  category?: string;
  cvss: BaseMetrics;
}

export interface PlannedScenario extends Planned {
  title: string;
  context: string;
  start: string;
  goal: string;
  exploitability?: Rating;
  exploitabilityRationale: string;
  impact?: Rating;
  impactRationale: string;
  /** Finding keys, in the order of the file (not an attack order). */
  findingKeys: string[];
}

export interface PlannedRecommendation extends Planned {
  title: string;
  description: string;
  category?: string;
  complexity?: Scale3;
  workload?: Scale3;
  cost?: Scale3;
  priority?: Scale3;
  findingKeys: string[];
}

export interface ImportPlan {
  findings: PlannedFinding[];
  scenarios: PlannedScenario[];
  recommendations: PlannedRecommendation[];
  /** New categories the audit gets (codes made from the names). */
  findingCategories: Category[];
  recommendationCategories: Category[];
  /** Report details read from the summary sheet; only the fields found. */
  mission: Partial<MissionDetails>;
  /** Links created: scenario steps and recommendation ↔ finding. */
  links: number;
  /** Scenarios with two findings or more: their steps need ordering in PwnPoint. */
  unorderedScenarios: number;
  /** For the user to check; none of them stops the import. */
  problems: string[];
}

const MAX_PROBLEMS = 200;
const short = (text: string, max = 40) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Full words some files use for CVSS metric values. */
const METRIC_WORDS: Record<string, string> = {
  network: 'N',
  adjacent: 'A',
  'adjacent network': 'A',
  local: 'L',
  physical: 'P',
  low: 'L',
  high: 'H',
  none: 'N',
  required: 'R',
  unchanged: 'U',
  changed: 'C',
};

const metricValue = (key: MetricKey, text: string): string | null => {
  const t = text.trim();
  const v = t.length === 1 ? t.toUpperCase() : (METRIC_WORDS[normalize(t)] ?? '');
  return (BASE_METRICS[key] as readonly string[]).includes(v) ? v : null;
};

const SEVERITY_WORDS: Record<string, Severity> = {
  none: 'None',
  info: 'None',
  informational: 'None',
  uncompliant: 'None',
  'non compliant': 'None',
  'non conforme': 'None',
  low: 'Low',
  faible: 'Low',
  medium: 'Medium',
  moyen: 'Medium',
  moyenne: 'Medium',
  high: 'High',
  elevee: 'High',
  eleve: 'High',
  haute: 'High',
  critical: 'Critical',
  critique: 'Critical',
};

const EXPLOITABILITY_WORDS: Record<string, Rating> = {
  rare: 1,
  unlikely: 2,
  'peu probable': 2,
  possible: 3,
  likely: 4,
  probable: 4,
  'very likely': 5,
  'tres probable': 5,
};
const IMPACT_WORDS: Record<string, Rating> = {
  negligible: 1,
  negligeable: 1,
  low: 2,
  faible: 2,
  medium: 3,
  moyen: 3,
  significant: 4,
  significatif: 4,
  important: 4,
  'very significant': 5,
  'tres significatif': 5,
  'tres important': 5,
};
const SCALE3_WORDS: Record<string, Scale3> = {
  low: 1,
  faible: 1,
  medium: 2,
  moyen: 2,
  moyenne: 2,
  high: 3,
  eleve: 3,
  elevee: 3,
};

/** Category codes from names: initials of the main words (Identity & Access Management → IAM). */
export function categoryCodes(names: string[], taken: Iterable<string>): Map<string, string> {
  const used = new Set(taken);
  const out = new Map<string, string>();
  const minor = new Set([
    'and',
    'in',
    'of',
    'the',
    'for',
    'de',
    'des',
    'du',
    'la',
    'le',
    'les',
    'et',
    'en',
  ]);
  for (const name of names) {
    const words = normalize(name)
      .split(' ')
      .filter((w) => w && !minor.has(w));
    const letters = words
      .map((w) => w[0] ?? '')
      .join('')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    let base = (letters.length >= 2 ? letters : (words[0] ?? 'CAT').slice(0, 3).toUpperCase())
      .replace(/^[^A-Z]+/, '')
      .slice(0, 6);
    if (base.length < 2) base = `C${base || 'A'}`;
    let code = base;
    for (let i = 2; used.has(code) || !CATEGORY_CODE.test(code); i++) {
      code = `${base.slice(0, 6 - String(i).length)}${i}`;
    }
    used.add(code);
    out.set(name, code);
  }
  return out;
}

/** "2026-03-02", "02/03/2026" or "2/3/26" → YYYY-MM-DD (day first), else ''. */
export function isoDate(c: CellValue | null | undefined): string {
  if (!c || c.kind === 'error') return '';
  if (c.kind === 'date') return c.text.slice(0, 10);
  const t = c.text.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(t);
  if (!dmy) return '';
  const y = dmy[3]?.length === 2 ? `20${dmy[3]}` : dmy[3];
  const [d, m] = [Number(dmy[1]), Number(dmy[2])];
  if (d < 1 || d > 31 || m < 1 || m > 12) return '';
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Report details from a summary sheet: each label's value is the next filled cell on its right. */
export function readSummary(sheet: Sheet, problems: string[] = []): Partial<MissionDetails> {
  const out: Partial<MissionDetails> = {};
  for (const row of sheet.rows) {
    const texts = row.map((c) => normalize(cellText(c)));
    texts.forEach((t, c) => {
      const field = SUMMARY_LABELS.find(([re]) => re.test(t))?.[1];
      if (!field) return;
      const after = row
        .slice(c + 1)
        .map((cell, i) => ({ cell, norm: texts[c + 1 + i] ?? '' }))
        .filter(({ cell }) => valueText(cell));
      if (field === 'dates') {
        const values = after.filter(({ norm }) => !/^(from|to|du|au|de|a)$/.test(norm));
        const [from, to] = [values[0]?.cell, values[1]?.cell];
        for (const [key, cell] of [
          ['from', from],
          ['to', to],
        ] as const) {
          if (!cell) continue;
          const iso = isoDate(cell);
          if (iso) out[key] = iso;
          else
            problems.push(`Summary: "${short(cellText(cell))}" is not a date, so it is not used.`);
        }
        return;
      }
      const value = after[0] ? valueText(after[0].cell) : '';
      if (!value || out[field] !== undefined) return;
      if (field === 'auditors') {
        out.auditors = value
          .split(/[,;/\n]+/)
          .map((a) => a.trim())
          .filter(Boolean);
      } else out[field] = value;
    });
  }
  return out;
}

interface Table {
  mapping: SheetMapping;
  /** Data rows: [1-based row number, field → cell]. */
  rows: [number, Map<string, CellValue | null>][];
}

function table(sheet: Sheet, mapping: SheetMapping): Table {
  const rows: Table['rows'] = [];
  for (let r = mapping.headerRow + 1; r < sheet.rows.length; r++) {
    const line = sheet.rows[r] ?? [];
    const values = new Map<string, CellValue | null>();
    mapping.columns.forEach((field, c) => {
      if (field) values.set(field, line[c] ?? null);
    });
    // Rows with nothing in the mapped columns are padding or helper tables: skipped.
    if ([...values.values()].some((v) => valueText(v))) rows.push([r + 1, values]);
  }
  return { mapping, rows };
}

/** Builds the import plan. `existingCodes`: category codes the audit already has. */
export function buildPlan(
  workbook: Workbook,
  mapping: ImportMapping,
  existingCodes: { finding: string[]; recommendation: string[] } = {
    finding: [],
    recommendation: [],
  },
): ImportPlan {
  const problems: string[] = [];
  const problem = (text: string) => {
    if (problems.length < MAX_PROBLEMS) problems.push(text);
  };
  const sheetOf = (role: SheetMapping['role']) => {
    const m = mapping.sheets.find((s) => s.role === role);
    const sheet = m && workbook.sheets.find((s) => s.name === m.sheet);
    return m && sheet ? table(sheet, m) : null;
  };
  const text = (v: Map<string, CellValue | null>, field: string) => valueText(v.get(field));

  // References and numbers, per kind. Items without a usable reference are numbered after.
  const keyed = <T extends Planned>(
    kind: string,
    t: Table | null,
    make: (row: number, v: Map<string, CellValue | null>, base: Planned) => T | null,
  ): T[] => {
    if (!t) return [];
    const out: T[] = [];
    const seen = new Set<string>();
    let seq = 0;
    for (const [row, v] of t.rows) {
      // Without a reference, title or description, a row is a total or a helper table.
      if (!['ref', 'title', 'description', 'context'].some((f) => valueText(v.get(f)))) continue;
      const raw = v.get('ref');
      if (raw?.kind === 'error')
        problem(`${t.mapping.sheet}, row ${row}: the reference is ${raw.text}.`);
      const ref = cleanRef(valueText(raw));
      const key = ref ? ref.toLowerCase() : `row:${t.mapping.sheet}:${row}`;
      if (seen.has(key)) {
        problem(
          `${t.mapping.sheet}, row ${row}: ${kind} ${ref} appears twice; only the first is imported.`,
        );
        continue;
      }
      seen.add(key);
      seq++;
      const number = mapping.keepRefs ? (refNumber(ref) ?? 0) : seq;
      const item = make(row, v, { key, number, row, ...(mapping.keepRefs && ref ? { ref } : {}) });
      if (item) out.push(item);
    }
    if (mapping.keepRefs) {
      // Items without a number in their reference continue after the highest one.
      let next = Math.max(0, ...out.map((i) => i.number)) + 1;
      for (const i of out) if (i.number === 0) i.number = next++;
    }
    return out;
  };

  const categoriesOf = (names: string[], kind: 'finding' | 'recommendation') => {
    const defaults = DEFAULTS[kind];
    const fresh = [...new Set(names.filter(Boolean))].filter(
      (n) => !defaults.some((d) => normalize(d.name) === normalize(n)),
    );
    const codes = categoryCodes(fresh, [...defaults.map((d) => d.code), ...existingCodes[kind]]);
    const codeOf = (name: string) =>
      defaults.find((d) => normalize(d.name) === normalize(name))?.code ?? codes.get(name);
    return { categories: fresh.map((name) => ({ code: codes.get(name) ?? '', name })), codeOf };
  };

  // Findings.
  const fTable = sheetOf('findings');
  const fCats = categoriesOf(
    mapping.keepRefs ? (fTable?.rows.map(([, v]) => text(v, 'category')) ?? []) : [],
    'finding',
  );
  const findings = keyed('vulnerability', fTable, (row, v, base): PlannedFinding => {
    const label = base.ref ?? `row ${row}`;
    let cvss: BaseMetrics = { ...DEFAULT_CVSS };
    const vector = text(v, 'vector');
    const missing: string[] = [];
    if (vector) {
      const parsed = parseVector(
        vector.startsWith(VECTOR_PREFIX) ? vector : VECTOR_PREFIX + vector.replace(/^\//, ''),
      );
      if (parsed.ok) cvss = parsed.metrics;
      else missing.push('vector');
    } else {
      const m: Record<string, string> = {};
      for (const key of METRIC_ORDER) {
        const value = metricValue(key, text(v, key));
        if (value) m[key] = value;
        else missing.push(key);
      }
      if (!missing.length) cvss = m as BaseMetrics;
    }
    if (missing.length) {
      problem(
        `Vulnerability ${label}: CVSS ${missing.join(', ')} missing or invalid. Set it in PwnPoint.`,
      );
    } else {
      const wanted = SEVERITY_WORDS[normalize(text(v, 'severity'))];
      const computed = calculateBaseScore(cvss).severity;
      if (wanted && wanted !== computed) {
        problem(
          `Vulnerability ${label}: the file says ${text(v, 'severity')}, the CVSS vector gives ${computed}.`,
        );
      }
    }
    const category = mapping.keepRefs ? fCats.codeOf(text(v, 'category')) : undefined;
    return {
      ...base,
      title: text(v, 'title'),
      description: text(v, 'description'),
      impact: text(v, 'impact'),
      assets: text(v, 'assets')
        .split(/[\n;,]+/)
        .map((a) => a.trim())
        .filter(Boolean),
      cvss,
      ...(category ? { category } : {}),
    };
  });

  const rating = (
    words: Record<string, Rating>,
    raw: string,
    what: string,
    label: string,
  ): Rating | undefined => {
    if (!raw) return undefined;
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 1 && n <= 5) return n as Rating;
    const r = words[normalize(raw)];
    if (!r)
      problem(`Scenario ${label}: ${what} "${short(raw)}" is not understood; it is not rated.`);
    return r;
  };
  const scenarios = keyed('scenario', sheetOf('scenarios'), (row, v, base): PlannedScenario => {
    const label = base.ref ?? `row ${row}`;
    const exploitability = rating(
      EXPLOITABILITY_WORDS,
      text(v, 'exploitability'),
      'exploitability',
      label,
    );
    const impact = rating(IMPACT_WORDS, text(v, 'impact'), 'impact', label);
    return {
      ...base,
      title: text(v, 'title'),
      context: text(v, 'context'),
      start: text(v, 'start'),
      goal: text(v, 'goal'),
      exploitabilityRationale: text(v, 'exploitabilityRationale'),
      impactRationale: text(v, 'impactRationale'),
      ...(exploitability ? { exploitability } : {}),
      ...(impact ? { impact } : {}),
      findingKeys: [],
    };
  });

  const rTable = sheetOf('recommendations');
  const rCats = categoriesOf(
    mapping.keepRefs ? (rTable?.rows.map(([, v]) => text(v, 'category')) ?? []) : [],
    'recommendation',
  );
  const recommendations = keyed('recommendation', rTable, (row, v, base) => {
    const label = base.ref ?? `row ${row}`;
    const out: PlannedRecommendation = {
      ...base,
      title: text(v, 'title'),
      description: text(v, 'description'),
      findingKeys: [],
    };
    const category = mapping.keepRefs ? rCats.codeOf(text(v, 'category')) : undefined;
    if (category) out.category = category;
    for (const key of ['complexity', 'workload', 'cost', 'priority'] as const) {
      const raw = text(v, key);
      if (!raw) continue;
      const n = Number(raw);
      const value = isScale3(n) ? n : SCALE3_WORDS[normalize(raw)];
      if (value) out[key] = value;
      else
        problem(
          `Recommendation ${label}: ${key} "${short(raw)}" is not 1, 2 or 3; it is not rated.`,
        );
    }
    return out;
  });

  // Links: each row ties a finding to a scenario and/or a recommendation.
  const byKey = <T extends Planned>(list: T[]) => new Map(list.map((i) => [i.key, i]));
  const fByKey = byKey(findings);
  const sByKey = byKey(scenarios);
  const rByKey = byKey(recommendations);
  let links = 0;
  const lTable = sheetOf('links');
  const errorRows = new Map<string, number[]>();
  for (const [row, v] of lTable?.rows ?? []) {
    const where = `${lTable?.mapping.sheet}, row ${row}`;
    let reported = false;
    const look = <T>(field: string, map: Map<string, T>, kind: string): T | undefined => {
      const cell = v.get(field);
      const skipped = field === 'finding' ? ', so this link is skipped' : '';
      if (cell?.kind === 'error') {
        if (field === 'finding') {
          problem(`${where}: the ${kind} reference is ${cell.text} (an Excel error)${skipped}.`);
          reported = true;
        } else {
          // Usually a lookup with nothing to find (a finding in no scenario): counted, told once.
          errorRows.set(kind, [...(errorRows.get(kind) ?? []), row]);
        }
        return undefined;
      }
      const ref = cleanRef(valueText(cell));
      if (!ref) return undefined;
      const item = map.get(ref.toLowerCase());
      if (!item) {
        problem(`${where}: ${kind} ${short(ref)} is not in the file${skipped}.`);
        reported = true;
      }
      return item;
    };
    const f = look('finding', fByKey, 'vulnerability');
    const s = look('scenario', sByKey, 'scenario');
    const r = look('recommendation', rByKey, 'recommendation');
    if (!f) {
      if ((s || r) && !reported) problem(`${where}: no vulnerability, so this link is skipped.`);
      continue;
    }
    if (s && !s.findingKeys.includes(f.key)) {
      s.findingKeys.push(f.key);
      links++;
    }
    if (r && !r.findingKeys.includes(f.key)) {
      r.findingKeys.push(f.key);
      links++;
    }
  }

  for (const [kind, rows] of errorRows) {
    const list = rows.length > 6 ? `${rows.slice(0, 5).join(', ')}…` : rows.join(', ');
    problem(
      `${lTable?.mapping.sheet}: ${rows.length} row${rows.length > 1 ? 's have' : ' has'} an Excel error instead of a ${kind} reference (row${rows.length > 1 ? 's' : ''} ${list}); they get no ${kind} link.`,
    );
  }

  const summary = sheetOf('summary');
  const summarySheet = summary && workbook.sheets.find((s) => s.name === summary.mapping.sheet);
  const mission = summarySheet ? readSummary(summarySheet, problems) : {};

  return {
    findings,
    scenarios,
    recommendations,
    findingCategories: fCats.categories,
    recommendationCategories: rCats.categories,
    mission,
    links,
    unorderedScenarios: scenarios.filter((s) => s.findingKeys.length > 1).length,
    problems,
  };
}
