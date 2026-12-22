import type { Finding } from '../findings/model';
import { EntityPreview } from '../report/EntityPreview';
import type { Vault } from '../storage/vault';
import { useAudits } from '../ui/audits';

/** A vulnerability's slides in the report. */
export function SlidePreview({ vault, finding }: { vault: Vault; finding: Finding }) {
  const { projects } = useAudits(vault);
  const project = projects?.find((p) => p.id === finding.projectId);
  return (
    <EntityPreview
      vault={vault}
      project={project}
      kind="finding"
      id={finding.id}
      edited={finding}
    />
  );
}
