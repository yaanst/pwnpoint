import { useEffect, useState } from 'preact/hooks';
import type { Finding, Project } from '../findings/model';
import { whenSaved } from '../findings/pendingSaves';
import { listFindings } from '../findings/repository';
import type { Recommendation } from '../recommendations/model';
import { listRecommendations } from '../recommendations/repository';
import { type Check, reportChecks } from '../report/checks';
import type { Scenario } from '../scenarios/model';
import { listScenarios } from '../scenarios/repository';
import type { FileState, Vault } from '../storage/vault';

export interface AuditData {
  projectId: string;
  findings: Finding[];
  scenarios: Scenario[];
  recommendations: Recommendation[];
  evidenceCounts: Map<string, number>;
  /** Whether a file on disk has the latest work. */
  file: FileState;
}

async function load(vault: Vault, projectId: string): Promise<AuditData> {
  await whenSaved();
  return {
    projectId,
    findings: await listFindings(vault, projectId),
    scenarios: await listScenarios(vault, projectId),
    recommendations: await listRecommendations(vault, projectId),
    evidenceCounts: await vault.evidenceCounts(),
    file: await vault.fileState(projectId),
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
