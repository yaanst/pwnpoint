import { useEffect, useState } from 'preact/hooks';
import type { Vault } from '../storage/vault';
import { findingHref } from '../ui/router';
import { type Finding, findingRef, sortForReport } from './model';
import { listFindings } from './repository';

/** Previous / next vulnerability in report order, to review an audit one by one. */
export function FindingNavigation({ vault, finding }: { vault: Vault; finding: Finding }) {
  const [all, setAll] = useState<Finding[]>([]);
  useEffect(() => {
    void listFindings(vault, finding.projectId).then((list) => setAll(sortForReport(list)));
  }, [vault, finding.projectId]);
  const at = all.findIndex((f) => f.id === finding.id);
  if (at < 0 || all.length < 2) return null;
  const go = (f: Finding | undefined, label: string, arrow: string) => (
    <button
      type="button"
      class="quiet"
      disabled={!f}
      aria-label={f ? `${label} vulnerability: ${findingRef(f)}` : `${label} vulnerability`}
      title={f ? `${findingRef(f)} ${f.title}` : undefined}
      onClick={() => f && (location.hash = findingHref(f.id))}
    >
      {arrow}
    </button>
  );
  return (
    <span class="row" role="group" aria-label={`Vulnerability ${at + 1} of ${all.length}`}>
      {go(all[at - 1], 'Previous', '←')}
      {go(all[at + 1], 'Next', '→')}
    </span>
  );
}
