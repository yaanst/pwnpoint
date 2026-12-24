import type { Evidence } from '../evidence/repository';
import type { Category } from '../findings/categories';
import {
  type Finding,
  findingRef,
  nextNumberFor,
  type Project,
  withNumberTaken,
} from '../findings/model';
import {
  nextRecommendationNumber,
  type Recommendation,
  recommendationRef,
  withRecommendationNumberTaken,
} from '../recommendations/model';
import { EMPTY_MISSION, type MissionDetails } from '../report/mission';
import { type Scenario, scenarioRef } from '../scenarios/model';
import type { ProjectContent } from './validate';

/**
 * Merges an audit file into an audit of this browser, e.g. the work of two auditors who started
 * from the same file. Records are matched by id: what is only on one side is kept, what differs
 * on both sides is chosen by the auditor (the most recent by default), and what one side deleted
 * goes away unless the other side changed it since. Pure: contents in, content out.
 */

export type Side = 'local' | 'file';
export type RecordKind = 'finding' | 'scenario' | 'recommendation';

export interface RecordName {
  kind: RecordKind;
  id: string;
  ref: string;
  title: string;
}

/** A record that is not the same on both sides. */
export interface Difference extends RecordName {
  /** What differs, in words: "description", "CVSS score"… */
  fields: string[];
  localAt: number;
  fileAt: number;
  /** The version used: the auditor's choice, or the most recent one. */
  use: Side;
}

export interface MergeOutcome {
  /** The audit after the merge. Records left as they are keep their identity (same object). */
  content: ProjectContent;
  differences: Difference[];
  /** Only in the file: added here. */
  added: RecordName[];
  /** Deleted by the other auditor and not changed here since: deleted here too. */
  removed: RecordName[];
  /** Two records had the same reference: the file's one got the next number. */
  renumbered: { from: string; to: string; title: string }[];
  /** Images added, replaced by a more recent version, or removed. */
  images: { added: number; updated: number; removed: number };
  /** Vulnerabilities with an image edited on both sides: only the latest edit is kept. */
  checkImages: string[];
  /** Audit details filled in differently on both sides: this browser's text is kept. */
  keptDetails: string[];
  /** Lines of the audit details that only the file has, added to this browser's. */
  joinedLists: { name: string; lines: string[] }[];
}

type Image = ProjectContent['evidence'][number];

/** When an image last changed. */
const stamp = (e: Evidence) => e.updatedAt ?? e.createdAt;

type Item = Finding | Scenario | Recommendation;

const FIELD_NAMES: Record<string, string> = {
  title: 'title',
  ref: 'reference',
  number: 'reference',
  category: 'reference',
  assets: 'affected assets',
  description: 'description',
  impact: 'impact',
  steps: 'steps',
  references: 'references',
  evidenceCaption: 'evidence caption',
  status: 'status',
  cvss: 'CVSS score',
  cvssEnv: 'CVSS score',
  cvssRated: 'CVSS score',
  severityOverride: 'adjusted severity',
  retest: 'retest',
  notes: 'private notes',
  scannerId: 'scanner id',
  start: 'starting position',
  goal: 'goal',
  context: 'description',
  exploitability: 'exploitability',
  exploitabilityRationale: 'exploitability',
  impactRationale: 'impact',
  stepsUnordered: 'steps',
  complexity: 'rating',
  workload: 'rating',
  cost: 'rating',
  priority: 'rating',
  findingIds: 'linked vulnerabilities',
};

/** A value as text to compare: empty ones count as missing, and key order does not matter. */
function canonical(v: unknown): string {
  if (v === undefined || v === null || v === '') return '';
  if (Array.isArray(v)) return v.length ? `[${v.map(canonical).join('\u0001')}]` : '';
  if (typeof v === 'object') {
    const inner = Object.entries(v)
      .map(([k, x]) => [k, canonical(x)] as const)
      .filter(([, x]) => x)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return inner.length ? `{${inner.map(([k, x]) => `${k}:${x}`).join('\u0002')}}` : '';
  }
  return JSON.stringify(v);
}

/** What differs between two versions of a record, in words. */
function changedFields(a: Item, b: Item): string[] {
  const x = a as unknown as Record<string, unknown>;
  const y = b as unknown as Record<string, unknown>;
  const names = new Set<string>();
  for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) {
    if (['id', 'projectId', 'createdAt', 'updatedAt'].includes(key)) continue;
    const of = (o: Record<string, unknown>) =>
      canonical(key === 'findingIds' ? [...(o[key] as string[])].sort() : o[key]);
    if (of(x) !== of(y)) names.add(FIELD_NAMES[key] ?? key);
  }
  return [...names];
}

const REF: { [K in RecordKind]: (item: Item) => string } = {
  finding: (i) => findingRef(i as Finding),
  scenario: (i) => scenarioRef(i as Scenario),
  recommendation: (i) => recommendationRef(i as Recommendation),
};

const later = (a: Record<string, number> = {}, b: Record<string, number> = {}) => {
  const out = { ...a };
  for (const [k, n] of Object.entries(b)) out[k] = Math.max(out[k] ?? n, n);
  return out;
};

const addCategories = (have: Category[] = [], more: Category[] = []): Category[] => [
  ...have,
  ...more.filter((c) => !have.some((h) => h.code === c.code)),
];

const TEXTS = {
  client: 'client',
  product: 'product',
  from: 'first day',
  to: 'last day',
  leadAuditor: 'lead auditor',
  auditType: 'assessment type',
  scope: 'scope',
  infraType: 'infrastructure type',
  comments: 'comments',
  securityLevelReason: 'reason for the security level',
  retestSummary: 'conclusion of the retest',
} as const satisfies Partial<Record<keyof MissionDetails, string>>;

const LISTS = [
  ['auditors', 'Auditors'],
  ['strengths', 'Strengths'],
  ['weaknesses', 'Areas of improvement'],
] as const;

const LEVELS = [
  ['securityLevel', 'securityLevelNote', 'security level'],
  ['retestLevel', 'retestLevelNote', 'security level after the retest'],
] as const;

/** This side's details, completed with the file's: empty texts are filled and lists joined. */
function mergeDetails(
  local: MissionDetails | undefined,
  file: MissionDetails | undefined,
): Pick<MergeOutcome, 'keptDetails' | 'joinedLists'> & { mission: MissionDetails | undefined } {
  if (!file) return { mission: local, keptDetails: [], joinedLists: [] };
  // Report options of the file only when this audit has none of its own.
  let mission: MissionDetails = { ...EMPTY_MISSION, ...file, ...local };
  const kept: string[] = [];
  for (const [key, name] of Object.entries(TEXTS) as [keyof typeof TEXTS, string][]) {
    const mine = local?.[key]?.trim() ?? '';
    const theirs = file[key]?.trim() ?? '';
    if (!mine && theirs) mission[key] = file[key] ?? '';
    else if (theirs && theirs !== mine) kept.push(name);
  }
  // A chosen level goes with its explanation: they are never taken from different sides.
  for (const [level, note, name] of LEVELS) {
    if (!local?.[level]) continue;
    if (!local[note]) {
      const { [note]: _theirs, ...rest } = mission;
      mission = rest;
    }
    const same = file[level] === local[level] && (file[note] ?? '') === (local[note] ?? '');
    if (file[level] && !same) kept.push(name);
  }
  const joinedLists: MergeOutcome['joinedLists'] = [];
  for (const [key, name] of LISTS) {
    const mine = local?.[key] ?? [];
    const has = new Set(mine.map((t) => t.trim().toLowerCase()));
    const lines = file[key].filter((t) => t.trim() && !has.has(t.trim().toLowerCase()));
    mission[key] = [...mine, ...lines];
    if (mine.length && lines.length) joinedLists.push({ name, lines });
  }
  return { mission, keptDetails: kept, joinedLists };
}

export function mergeAudits(
  local: ProjectContent,
  file: ProjectContent,
  choices: ReadonlyMap<string, Side> = new Map(),
): MergeOutcome {
  const projectId = local.project.id;
  const goneHere = local.project.deleted ?? {};
  const goneThere = file.project.deleted ?? {};
  const differences: Difference[] = [];
  const added: RecordName[] = [];
  const removed: RecordName[] = [];
  const nameOf = (kind: RecordKind, i: Item): RecordName => ({
    kind,
    id: i.id,
    ref: REF[kind](i),
    title: i.title,
  });

  // A screenshot added to a vulnerability after the other side deleted it counts as a change.
  const lastImage = (list: ProjectContent['evidence']) => {
    const at = new Map<string, number>();
    for (const { meta } of list) {
      at.set(meta.findingId, Math.max(at.get(meta.findingId) ?? 0, stamp(meta)));
    }
    return at;
  };
  const imagesHere = lastImage(local.evidence);
  const imagesThere = lastImage(file.evidence);
  const changedAt = (i: Item, at: Map<string, number>) => Math.max(i.updatedAt, at.get(i.id) ?? 0);

  /** One list of records merged by id, this browser's order first. */
  const mergeList = <T extends Item>(kind: RecordKind, mine: T[], theirs: T[]): T[] => {
    const other = new Map(theirs.map((i) => [i.id, { ...i, projectId } as T]));
    const out: T[] = [];
    for (const l of mine) {
      const f = other.get(l.id);
      other.delete(l.id);
      if (!f) {
        if ((goneThere[l.id] ?? -1) >= changedAt(l, imagesHere)) removed.push(nameOf(kind, l));
        else out.push(l);
        continue;
      }
      const fields = changedFields(l, f);
      if (!fields.length) {
        out.push(l);
        continue;
      }
      const use = choices.get(l.id) ?? (f.updatedAt > l.updatedAt ? 'file' : 'local');
      differences.push({
        ...nameOf(kind, l),
        title: l.title || f.title,
        fields,
        localAt: l.updatedAt,
        fileAt: f.updatedAt,
        use,
      });
      const kept: T = use === 'file' ? f : l;
      const latest = Math.max(l.updatedAt, f.updatedAt);
      // Choosing the older version is a change of its own: the next merge must not undo it.
      out.push(kept.updatedAt < latest ? { ...kept, updatedAt: latest + 1 } : kept);
    }
    for (const f of other.values()) {
      if ((goneHere[f.id] ?? -1) >= changedAt(f, imagesThere)) continue;
      added.push(nameOf(kind, f));
      out.push(f);
    }
    return out;
  };

  let findings = mergeList('finding', local.findings, file.findings);
  let scenarios = mergeList('scenario', local.scenarios, file.scenarios);
  let recommendations = mergeList('recommendation', local.recommendations, file.recommendations);

  // Links. The version kept of a recommendation cannot know the vulnerabilities that only the
  // other side has: links to those are added from the other version.
  const ids = new Set(findings.map((f) => f.id));
  const side = (c: ProjectContent) => ({
    known: new Set(c.findings.map((f) => f.id)),
    links: new Map(c.recommendations.map((r) => [r.id, r.findingIds])),
  });
  const here = side(local);
  const there = side(file);
  const used = new Map(differences.map((d) => [d.id, d.use]));
  recommendations = recommendations.map((r) => {
    const use = used.get(r.id);
    const [own, other] = use === 'file' ? [there, here] : [here, there];
    const more = use ? (other.links.get(r.id) ?? []).filter((id) => !own.known.has(id)) : [];
    const next = [...new Set([...r.findingIds, ...more])].filter((id) => ids.has(id));
    const same =
      next.length === r.findingIds.length && next.every((id, i) => id === r.findingIds[i]);
    return same ? r : { ...r, findingIds: next, updatedAt: r.updatedAt + 1 };
  });

  const { mission, keptDetails, joinedLists } = mergeDetails(
    local.project.mission,
    file.project.mission,
  );
  let project: Project = {
    ...local.project,
    nextFindingNumber: Math.max(local.project.nextFindingNumber, file.project.nextFindingNumber),
    categoryCounters: later(local.project.categoryCounters, file.project.categoryCounters),
    categories: addCategories(local.project.categories, file.project.categories),
    nextScenarioNumber: Math.max(
      local.project.nextScenarioNumber ?? 1,
      file.project.nextScenarioNumber ?? 1,
    ),
    nextRecommendationNumber: Math.max(
      local.project.nextRecommendationNumber ?? 1,
      file.project.nextRecommendationNumber ?? 1,
    ),
    recommendationCounters: later(
      local.project.recommendationCounters,
      file.project.recommendationCounters,
    ),
    recommendationCategories: addCategories(
      local.project.recommendationCategories,
      file.project.recommendationCategories,
    ),
    ...(mission ? { mission } : {}),
  };

  // References must stay unique: two auditors who both added a VLN.07 did not mean the same one.
  const renumbered: MergeOutcome['renumbered'] = [];
  const settle = <T extends Item>(
    kind: RecordKind,
    items: T[],
    mine: T[],
    next: (item: T) => number,
    take: (item: T, number: number) => void,
  ): T[] => {
    const key = (i: Item) => REF[kind](i).toLowerCase();
    const before = new Map(mine.map((i) => [i.id, key(i)]));
    // What this browser already shows keeps its reference: only the file's may change.
    const settled = (i: T) => before.get(i.id) === key(i);
    const taken = new Set(items.filter(settled).map(key));
    return items.map((i) => {
      if (settled(i)) return i;
      if (!taken.has(key(i))) {
        taken.add(key(i));
        return i;
      }
      const { ref: _ref, ...bare } = i;
      let moved = bare as T;
      do {
        const number = next(moved);
        take(moved, number);
        moved = { ...moved, number };
      } while (taken.has(key(moved)));
      taken.add(key(moved));
      moved = { ...moved, updatedAt: moved.updatedAt + 1 };
      renumbered.push({ from: REF[kind](i), to: REF[kind](moved), title: i.title });
      return moved;
    });
  };
  findings = settle(
    'finding',
    findings,
    local.findings,
    (f) => nextNumberFor(project, f.category),
    (f, n) => (project = withNumberTaken(project, f.category, n)),
  );
  scenarios = settle(
    'scenario',
    scenarios,
    local.scenarios,
    () => project.nextScenarioNumber ?? 1,
    (_, n) => (project = { ...project, nextScenarioNumber: n + 1 }),
  );
  recommendations = settle(
    'recommendation',
    recommendations,
    local.recommendations,
    (r) => nextRecommendationNumber(project, r.category),
    (r, n) => (project = withRecommendationNumberTaken(project, r.category, n)),
  );

  // Images have their own dates: a redaction on either side is never undone by the merge.
  const images = { added: 0, updated: 0, removed: 0 };
  const others = new Map(
    file.evidence.map((e) => [e.meta.id, { ...e, meta: { ...e.meta, projectId } }]),
  );
  const evidence: Image[] = [];
  const replaced = new Set<Image>();
  const editedTwice = new Set<string>();
  /**
   * The latest caption and order, and the latest pixels, each on its own: a caption typed on one
   * side must not bring back the image as it was before the other side redacted it.
   */
  const newestOf = (l: Image, f: Image): Image => {
    if (l.meta.imageAt && f.meta.imageAt && l.meta.imageAt !== f.meta.imageAt) {
      editedTwice.add(l.meta.findingId);
    }
    const meta = stamp(f.meta) > stamp(l.meta) ? f.meta : l.meta;
    const pixels = (f.meta.imageAt ?? 0) > (l.meta.imageAt ?? 0) ? f : l;
    if (meta === l.meta && pixels === l) return l;
    const { imageAt: _at, ...rest } = meta;
    const { width, height, byteLength, imageAt } = pixels.meta;
    const merged: Image = {
      meta: { ...rest, width, height, byteLength, ...(imageAt ? { imageAt } : {}) },
      bytes: pixels.bytes,
    };
    replaced.add(merged);
    return merged;
  };
  for (const l of local.evidence) {
    const f = others.get(l.meta.id);
    others.delete(l.meta.id);
    if (!ids.has(l.meta.findingId)) continue; // gone with its vulnerability
    if (!f && (goneThere[l.meta.id] ?? -1) >= stamp(l.meta)) images.removed++;
    else evidence.push(f ? newestOf(l, f) : l);
  }
  for (const f of others.values()) {
    if (!ids.has(f.meta.findingId) || (goneHere[f.meta.id] ?? -1) >= stamp(f.meta)) continue;
    images.added++;
    evidence.push(f);
  }
  images.updated = evidence.filter((e) => replaced.has(e)).length;
  const position = new Map<string, number>();
  const ordered = evidence
    .map((e, i) => ({ e, i }))
    .sort((a, b) => a.e.meta.order - b.e.meta.order || a.i - b.i)
    .map(({ e }) => {
      const order = position.get(e.meta.findingId) ?? 0;
      position.set(e.meta.findingId, order + 1);
      return e.meta.order === order ? e : { ...e, meta: { ...e.meta, order } };
    });

  // Deletions of both sides, except of what came back because it was changed afterwards.
  const alive = new Set([
    ...ids,
    ...scenarios.map((s) => s.id),
    ...recommendations.map((r) => r.id),
    ...ordered.map((e) => e.meta.id),
  ]);
  const deleted = Object.fromEntries(
    Object.entries(later(goneHere, goneThere)).filter(([id]) => !alive.has(id)),
  );
  if (Object.keys(deleted).length) project.deleted = deleted;
  else delete project.deleted;

  return {
    content: { project, findings, scenarios, recommendations, evidence: ordered },
    differences,
    added,
    removed,
    renumbered,
    images,
    checkImages: findings.filter((f) => editedTwice.has(f.id)).map(findingRef),
    keptDetails,
    joinedLists,
  };
}

/** True when the merge would change nothing here. */
export const nothingToMerge = (o: MergeOutcome): boolean =>
  !o.added.length &&
  !o.removed.length &&
  !o.differences.some((d) => d.use === 'file') &&
  !o.images.added &&
  !o.images.updated &&
  !o.images.removed &&
  !o.joinedLists.length;
