import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { getEvidenceBytes, listEvidence } from '../evidence/repository';
import type { Finding, Project } from '../findings/model';
import { whenSaved } from '../findings/pendingSaves';
import { listFindings } from '../findings/repository';
import type { Recommendation } from '../recommendations/model';
import { listRecommendations } from '../recommendations/repository';
import type { Scenario } from '../scenarios/model';
import { listScenarios } from '../scenarios/repository';
import type { EvidenceRef } from '../slides/layout';
import { canvasMeasure } from '../slides/measure';
import { type SlideTheme, themeImages } from '../slides/theme';
import { loadTheme } from '../slides/themeStore';
import type { Vault } from '../storage/vault';
import { on } from '../ui/events';
import { buildReportDeck, type ReportDeck, type ReportKind } from './deck';
import { MAX_FINDING_IMAGES, reportFindings } from './sections';

/** The record being edited: shown instead of the saved one, as the auditor types. */
export interface Edited {
  finding?: Finding;
  scenario?: Scenario;
  recommendation?: Recommendation;
}

export interface ReportData {
  deck: ReportDeck;
  /** The template with this audit's language and footer. */
  theme: SlideTheme;
  /** Object URLs of the images, by image source. */
  urls: Record<string, string>;
  /**
   * PNG bytes of the images, by image source: every image of the report, or only those of the
   * edited vulnerability when a record is being edited.
   */
  bytes: Record<string, Uint8Array<ArrayBuffer>>;
  findings: Finding[];
  scenarios: Scenario[];
  recommendations: Recommendation[];
  /** Screenshots of each vulnerability of the report, in order. */
  evidence: Map<string, EvidenceRef[]>;
  /** The edited vulnerability is a draft: it is in `deck`, but not in the real report. */
  draft: boolean;
  /** The deck with the last keystrokes (`deck` follows typing with a short delay). */
  fresh: () => ReportDeck;
}

type Records = Pick<
  ReportData,
  'findings' | 'scenarios' | 'recommendations' | 'evidence' | 'bytes'
>;

/** Delay before the deck follows typing. */
const TYPING_MS = 150;

const swap = <T extends { id: string }>(list: T[], edited: T | undefined): T[] =>
  !edited
    ? list
    : list.some((x) => x.id === edited.id)
      ? list.map((x) => (x.id === edited.id ? edited : x))
      : [...list, edited];

async function loadRecords(
  vault: Vault,
  projectId: string,
  editedFinding: string | undefined,
  allImages: boolean,
): Promise<Records> {
  await whenSaved();
  const [findings, scenarios, recommendations] = await Promise.all([
    listFindings(vault, projectId),
    listScenarios(vault, projectId),
    listRecommendations(vault, projectId),
  ]);
  const evidence = new Map<string, EvidenceRef[]>();
  const bytes: Records['bytes'] = {};
  const shown = new Set(reportFindings(findings).map((f) => f.id));
  if (editedFinding) shown.add(editedFinding);
  for (const id of shown) {
    const list = await listEvidence(vault, id);
    evidence.set(id, list);
    if (!allImages && id !== editedFinding) continue;
    const shownAt = (retest: boolean) =>
      list.filter((e) => !!e.retest === retest).slice(0, MAX_FINDING_IMAGES);
    for (const e of [...shownAt(false), ...shownAt(true)]) {
      const b = await getEvidenceBytes(vault, e.id);
      if (b) bytes[e.id] = b;
    }
  }
  return { findings, scenarios, recommendations, evidence, bytes };
}

/**
 * The report deck of an audit, kept up to date: the only slides previews and exports show. Null
 * while loading. `edited` replaces a saved record; pass the editor's state object itself, so
 * that it changes only when the record does.
 */
export function useReportDeck(
  vault: Vault,
  project: Project | null | undefined,
  edited: Edited | undefined,
  kind: ReportKind = 'audit',
): ReportData | null {
  const { finding, scenario, recommendation } = edited ?? {};
  const editing = !!(finding || scenario || recommendation);
  const projectId = project?.id;
  const [template, setTemplate] = useState<SlideTheme | null>(null);
  const [records, setRecords] = useState<Records | null>(null);

  useEffect(() => {
    let live = true;
    const load = () =>
      void whenSaved()
        .then(() => loadTheme(vault))
        .then((t) => live && setTemplate(t));
    load();
    const off = on('theme-changed', load);
    return () => {
      live = false;
      off();
    };
  }, [vault]);

  const findingId = finding?.id;
  useEffect(() => {
    setRecords(null);
    if (!projectId) return;
    let last = 0;
    const load = () => {
      const mine = ++last;
      // An older, slower read never replaces a newer one.
      void loadRecords(vault, projectId, findingId, !editing).then(
        (r) => mine === last && setRecords(r),
      );
    };
    load();
    const offs = [
      on('evidence-changed', load),
      on('recommendations-changed', load),
      on('audit-imported', load),
    ];
    return () => {
      last = -1;
      offs.forEach((off) => off());
    };
  }, [vault, projectId, findingId, editing]);

  const build = () => {
    if (!project || !template || !records) return null;
    const findings = swap(records.findings, finding);
    const scenarios = swap(records.scenarios, scenario);
    const recommendations = swap(records.recommendations, recommendation);
    const deck = buildReportDeck(
      {
        kind,
        project,
        findings,
        scenarios,
        recommendations,
        evidence: records.evidence,
        ...(finding ? { draftId: finding.id } : {}),
      },
      template,
      canvasMeasure,
    );
    return { deck, findings, scenarios, recommendations };
  };
  const latest = useRef(build);
  latest.current = build;

  const [built, setBuilt] = useState<ReturnType<typeof build>>(null);
  const loaded = useRef<{
    records: Records | null;
    template: SlideTheme | null;
    kind: ReportKind;
  }>(null);
  useEffect(() => {
    // Now after loading or for the other report; a little later while typing.
    const last = loaded.current;
    const now = last?.records !== records || last.template !== template || last.kind !== kind;
    loaded.current = { records, template, kind };
    if (now) {
      setBuilt(latest.current());
      return;
    }
    const timer = setTimeout(() => setBuilt(latest.current()), TYPING_MS);
    return () => clearTimeout(timer);
  }, [
    records,
    template,
    kind,
    project?.mission,
    project?.recommendationCategories,
    finding,
    scenario,
    recommendation,
  ]);

  const bytes = useMemo(
    () => (records && template ? { ...records.bytes, ...themeImages(template) } : {}),
    [records, template],
  );
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    const made = Object.fromEntries(
      Object.entries(bytes).map(([source, b]) => [
        source,
        URL.createObjectURL(new Blob([b], { type: 'image/png' })),
      ]),
    );
    setUrls(made);
    return () => Object.values(made).forEach((u) => URL.revokeObjectURL(u));
  }, [bytes]);

  if (!built || !records) return null;
  return {
    ...built,
    theme: built.deck.theme,
    urls,
    bytes,
    evidence: records.evidence,
    draft: !!finding && finding.status !== 'validated',
    fresh: () => latest.current()?.deck ?? built.deck,
  };
}
