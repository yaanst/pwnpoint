import { type BaseMetrics, calculateBaseScore } from '../cvss/cvss31';
import { allCategories, type Category, DEFAULT_CATEGORIES } from '../findings/categories';
import {
  DEFAULT_CVSS,
  type Finding,
  isCvssRated,
  SEVERITY_VIEWS,
  type SeverityView,
} from '../findings/model';
import type { MissionDetails } from '../report/mission';

/**
 * Vulnerability library: write-ups reused from one audit to the next. An entry holds only generic
 * text: nothing that belongs to one client is ever copied into it. Pure module.
 */

export type LibraryLanguage = 'en' | 'fr';
export const LANGUAGE_NAMES: Record<LibraryLanguage, string> = { en: 'English', fr: 'French' };

export interface LibraryRecommendation {
  title: string;
  /** Markdown-lite. */
  description: string;
}

export interface LibraryEntry {
  id: string;
  title: string;
  /** Vulnerability category code (NET, WEB…). */
  category?: string;
  /** Markdown-lite. */
  description: string;
  impact: string;
  steps: string[];
  /** URLs or citations, stored as text and never fetched. */
  references: string[];
  /** Usual base score; the auditor checks it in each audit. */
  cvss: BaseMetrics;
  /** Whether the CVSS was set (as on a vulnerability). */
  cvssRated?: boolean;
  language: LibraryLanguage;
  recommendation?: LibraryRecommendation;
  createdAt: number;
  updatedAt: number;
}

export function newEntry(id: string, now: number): LibraryEntry {
  return {
    id,
    title: '',
    description: '',
    impact: '',
    steps: [],
    references: [],
    cvss: { ...DEFAULT_CVSS },
    cvssRated: false,
    language: 'en',
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * An entry from a vulnerability. Every field is listed by hand: assets, evidence, its caption,
 * private notes, retest, environmental metrics, severity override and imported reference stay in
 * the audit, and so does anything added to vulnerabilities later. An audit's own category is left
 * out too: other audits do not have it, and its name can identify the client.
 */
export function entryFromFinding(
  f: Finding,
  options: {
    id: string;
    now: number;
    language: LibraryLanguage;
    recommendation?: LibraryRecommendation | undefined;
  },
): LibraryEntry {
  const e: LibraryEntry = {
    id: options.id,
    title: f.title.trim(),
    description: f.description,
    impact: f.impact,
    steps: [...f.steps],
    references: [...f.references],
    cvss: { ...f.cvss },
    cvssRated: isCvssRated({
      cvss: f.cvss,
      ...(f.cvssRated === undefined ? {} : { cvssRated: f.cvssRated }),
    }),
    language: options.language,
    createdAt: options.now,
    updatedAt: options.now,
  };
  if (DEFAULT_CATEGORIES.some((c) => c.code === f.category) && f.category) e.category = f.category;
  if (options.recommendation) {
    const { title, description } = options.recommendation;
    e.recommendation = { title, description };
  }
  return e;
}

/**
 * `existing` with the content of `next`. What `next` does not have (category, score,
 * recommendation) is kept, so updating from a partial write-up never empties an entry.
 */
export function updatedEntry(existing: LibraryEntry, next: LibraryEntry): LibraryEntry {
  const e: LibraryEntry = { ...existing, ...next, id: existing.id, createdAt: existing.createdAt };
  if (!entrySeverityRated(next)) {
    e.cvss = existing.cvss;
    if (existing.cvssRated === undefined) delete e.cvssRated;
    else e.cvssRated = existing.cvssRated;
  }
  return e;
}

export type FindingContent = Pick<
  Finding,
  'title' | 'description' | 'impact' | 'steps' | 'references' | 'cvss' | 'cvssRated' | 'status'
>;

/** What a new vulnerability takes from an entry. Always a draft. */
export function findingContent(e: LibraryEntry): FindingContent {
  return {
    title: e.title,
    description: e.description,
    impact: e.impact,
    steps: [...e.steps],
    references: [...e.references],
    cvss: { ...e.cvss },
    cvssRated: entrySeverityRated(e),
    status: 'draft',
  };
}

/** The entry's category if the audit has it, else none. */
export function categoryIn(
  e: Pick<LibraryEntry, 'category'>,
  custom: readonly Category[] | undefined,
): string | undefined {
  return allCategories(custom).find((c) => c.code === e.category)?.code;
}

export const hasRecommendation = (
  e: LibraryEntry,
): e is LibraryEntry & { recommendation: LibraryRecommendation } =>
  !!e.recommendation && !!(e.recommendation.title.trim() || e.recommendation.description.trim());

function entrySeverityRated(e: LibraryEntry): boolean {
  return e.cvssRated ?? calculateBaseScore(e.cvss).score > 0;
}

export function entrySeverity(e: LibraryEntry): SeverityView {
  return entrySeverityRated(e) ? calculateBaseScore(e.cvss).severity : 'NotRated';
}

/** Lower case without accents, to compare text the way people search. */
export const fold = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

export const sameTitle = (a: string, b: string) => !!fold(a) && fold(a) === fold(b);

/** Entries that contain every word of `text` in their title, description or category. */
export function searchEntries(entries: readonly LibraryEntry[], text: string): LibraryEntry[] {
  const words = fold(text).split(/\s+/).filter(Boolean);
  return entries.filter((e) => {
    const name = DEFAULT_CATEGORIES.find((c) => c.code === e.category)?.name ?? '';
    const content = fold([e.title, e.description, e.category ?? '', name].join('\n'));
    return words.every((w) => content.includes(w));
  });
}

/** By title, then most severe first. Entries without a title come last. */
export function sortEntries(entries: readonly LibraryEntry[]): LibraryEntry[] {
  const rank = (e: LibraryEntry) => SEVERITY_VIEWS.indexOf(entrySeverity(e));
  return [...entries].sort(
    (a, b) =>
      Number(!a.title.trim()) - Number(!b.title.trim()) ||
      fold(a.title).localeCompare(fold(b.title), 'en', { numeric: true }) ||
      rank(a) - rank(b) ||
      a.createdAt - b.createdAt,
  );
}

export interface MergeResult {
  added: number;
  updated: number;
  /** Already here in the same or a newer version. */
  unchanged: number;
}

const count = (n: number) => `${n} library ${n === 1 ? 'entry' : 'entries'}`;

export function mergeMessage(r: MergeResult): string {
  const parts = [`${count(r.added)} added`];
  if (r.updated) parts.push(`${r.updated} updated`);
  if (r.unchanged) parts.push(`${r.unchanged} already up to date`);
  return `${parts.join(', ')}.`;
}

/** Something in a text that probably identifies the client. */
export interface ClientHint {
  kind:
    | 'Asset'
    | 'Client'
    | 'Product'
    | 'Audit name'
    | 'IP address'
    | 'E-mail address'
    | 'Internal host name';
  text: string;
}

const IPV4 =
  /(?<![\w.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\w]|\.\d)/g;
const IPV6 = /(?<![\w:])(?=[0-9a-f:]*\d)[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}(?![\w:])/gi;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const INTERNAL_HOST = /(?<![\w.-])(?:[\w-]+\.)+(?:local|lan|corp|internal|intra)(?![\w-])/gi;
/** Host labels too common to tell anything about a client. */
const COMMON_LABELS = new Set(
  'www app apps api web mail smtp ftp vpn dns test dev prod admin portal intranet login auth sso'.split(
    ' ',
  ),
);
const LEGAL_FORM =
  /[\s,]+(?:sa|sas|sarl|se|nv|bv|ag|gmbh|ltd|limited|llc|llp|plc|inc|corp|corporation|company|co|group|groupe|holding)\.?$/i;

/** What to look for from one asset line: the line, its host names, their machine and domain. */
function assetTerms(asset: string): string[] {
  const terms = [asset.trim()];
  for (const raw of asset.split(/[\s,;()<>"']+/)) {
    const host = raw
      .replace(/^[a-z][\w+.-]*:\/\//i, '')
      .replace(/^\\+/, '')
      .replace(/[/\\?#].*$/, '')
      .replace(/:\d+$/, '');
    if (!/^[\p{L}\p{N}_-]+(\.[\p{L}\p{N}_-]+)*$/u.test(host)) continue;
    const labels = host.split('.');
    if (labels.length === 1) {
      if (/\d/.test(host)) terms.push(host);
      continue;
    }
    if (labels.every((l) => /^\d+$/.test(l))) continue; // an IP address or a version number
    terms.push(host);
    const [machine = '', ...domain] = labels;
    if (!COMMON_LABELS.has(machine.toLowerCase())) terms.push(machine);
    if (domain.length > 1) terms.push(domain.join('.'));
  }
  return terms;
}

function contains(folded: string, term: string): boolean {
  const t = fold(term);
  if (t.length < 3) return false;
  const escaped = t.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u').test(folded);
}

/** Every piece of text of an entry, for `findClientData`. */
export const entryTexts = (e: LibraryEntry): string[] => [
  e.title,
  e.description,
  e.impact,
  ...e.steps,
  ...e.references,
  e.recommendation?.title ?? '',
  e.recommendation?.description ?? '',
];

/**
 * Likely client data in `texts`: the vulnerability's assets and their host names, the client and
 * product of the audit, its name, IP addresses, e-mail addresses and internal host names. A help for the
 * auditor's own review, not a guarantee.
 */
export function findClientData(
  texts: readonly string[],
  assets: readonly string[],
  audit?: { name: string; mission?: Pick<MissionDetails, 'client' | 'product'> },
): ClientHint[] {
  const text = texts.join('\n');
  const folded = fold(text);
  const hints: ClientHint[] = [];
  const add = (kind: ClientHint['kind'], value: string) => {
    if (!hints.some((h) => fold(h.text) === fold(value))) hints.push({ kind, text: value });
  };
  const known = (kind: ClientHint['kind'], terms: string[]) =>
    terms.filter((t) => contains(folded, t)).forEach((t) => add(kind, t));

  const client = audit?.mission?.client.trim() ?? '';
  known('Client', [client, client.replace(LEGAL_FORM, '')]);
  known('Product', [audit?.mission?.product.trim() ?? '']);
  // Report details are often filled in late: the audit's name usually holds the client's.
  const name = audit?.name.trim() ?? '';
  known('Audit name', [name, name.replace(/[\s_-]*\b(?:19|20)\d\d\b[\s_-]*/g, ' ').trim()]);
  for (const m of text.match(EMAIL) ?? []) add('E-mail address', m);
  for (const m of text.match(IPV4) ?? []) add('IP address', m);
  for (const m of text.match(IPV6) ?? []) if (isIpv6(m)) add('IP address', m);
  known('Asset', assets.flatMap(assetTerms));
  for (const m of text.match(INTERNAL_HOST) ?? []) add('Internal host name', m);
  // "dc01.acme.local" already covers "acme.local": show the longest only.
  return hints.filter(
    (h) => !hints.some((o) => o !== h && fold(o.text).includes(fold(h.text)) && o.kind === h.kind),
  );
}

/** Eight groups, or fewer with one "::". Leaves out times (12:30:05) and MAC addresses. */
const isIpv6 = (s: string) =>
  s.includes('::') ? s.split('::').length === 2 && s.length > 4 : s.split(':').length === 8;
