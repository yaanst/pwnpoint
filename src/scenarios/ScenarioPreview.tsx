import { EntityPreview } from '../report/EntityPreview';
import type { Vault } from '../storage/vault';
import { useAudits } from '../ui/audits';
import type { Scenario } from './model';

/** A scenario's slides in the report. */
export function ScenarioPreview({ vault, scenario }: { vault: Vault; scenario: Scenario }) {
  const { projects } = useAudits(vault);
  const project = projects?.find((p) => p.id === scenario.projectId);
  return (
    <EntityPreview
      vault={vault}
      project={project}
      kind="scenario"
      id={scenario.id}
      edited={scenario}
    />
  );
}
