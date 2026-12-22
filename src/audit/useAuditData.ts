import { useEffect, useState } from 'preact/hooks';
import type { Finding, Project } from '../findings/model';
import { whenSaved } from '../findings/pendingSaves';
import { listFindings } from '../findings/repository';
import type { Recommendation } from '../recommendations/model';
import { listRecommendations } from '../recommendations/repository';
import { type Check, reportChecks } from '../report/checks';
import type { Scenario } from '../scenarios/model';
import { listScenarios } from '../scenarios/repository';
import type { Vault } from '../storage/vault';

export interface AuditData {
  projectId: string;
  findings: Finding[];
  scenarios: Scenario[];
  recommendations: Recommendation[];
  evidenceCounts: Map<string, number>;
}

async function load(vault: Vault, projectId: string): Promise<AuditData> {
  await whenSaved();
  const evidenceCounts = new Map<string, number>();
  for (const { value: e } of await vault.list<{ findingId: string }>('evidence', projectId)) {
    evidenceCounts.set(e.findingId, (evidenceCounts.get(e.findingId) ?? 0) + 1);
  }
  return {
    projectId,
    findings: await listFindings(vault, projectId),
    scenarios: await listScenarios(vault, projectId),
    recommendations: await listRecommendations(vault, projectId),
    evidenceCounts,
  };
}

/**
 * Everything in an audit and what is left to do, kept up to date as records are saved. The
 * navigation, Audit details and Report all use these checks, so they never disagree.
 */
export function useAuditData(
  vault: Vault,
  project: Project | null,
): { data: AuditData | null; checks: Check[] } {
  const [data, setData] = useState<AuditData | null>(null);
  const id = project?.id ?? null;
  useEffect(() => {
    if (!id) return setData(null);
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () =>
      void load(vault, id).then(
        (d) => {
          if (!cancelled) setData(d);
        },
        () => undefined, // Locked while loading: the unlock screen takes over.
      );
    run();
    const off = vault.onChange(() => {
      clearTimeout(timer);
      timer = setTimeout(run, 250);
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
      off();
    };
  }, [vault, id]);
  const current = data?.projectId === id ? data : null;
  return { data: current, checks: project && current ? reportChecks({ project, ...current }) : [] };
}
