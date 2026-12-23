import { type Finding, findingRef, sortForReport } from '../findings/model';
import { type Recommendation, recommendationRef } from '../recommendations/model';
import { type Scenario, scenarioRef } from '../scenarios/model';
import { findingHref, recommendationHref, scenarioHref } from './router';

/** Finds a record of the current audit by reference, title or affected asset. Pure. */

export interface JumpTarget {
  href: string;
  ref: string;
  title: string;
  kind: 'Vulnerability' | 'Scenario' | 'Recommendation';
  /** What is searched, normalised. */
  text: string;
}

/** Lower case, without accents. */
const plain = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function jumpTargets(audit: {
  findings: Finding[];
  scenarios: Scenario[];
  recommendations: Recommendation[];
}): JumpTarget[] {
  const target = (
    kind: JumpTarget['kind'],
    href: string,
    ref: string,
    title: string,
    more: string[] = [],
  ): JumpTarget => ({
    kind,
    href,
    ref,
    title: title.trim() || `Untitled ${kind.toLowerCase()}`,
    text: plain([ref, title, ...more].join('\n')),
  });
  const byNumber = <T extends { number: number }>(list: T[]) =>
    [...list].sort((a, b) => a.number - b.number);
  return [
    ...sortForReport(audit.findings).map((f) =>
      target('Vulnerability', findingHref(f.id), findingRef(f), f.title, f.assets),
    ),
    ...byNumber(audit.scenarios).map((s) =>
      target('Scenario', scenarioHref(s.id), scenarioRef(s), s.title),
    ),
    ...byNumber(audit.recommendations).map((r) =>
      target('Recommendation', recommendationHref(r.id), recommendationRef(r), r.title),
    ),
  ];
}

/** Targets with every word of the query. References that start with it come first. */
export function searchTargets(targets: JumpTarget[], query: string): JumpTarget[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const found = targets.filter((t) => words.every((w) => t.text.includes(w)));
  const [first] = words;
  if (!first) return found;
  const starts = (t: JumpTarget) => plain(t.ref).startsWith(first);
  return [...found.filter(starts), ...found.filter((t) => !starts(t))];
}
