import { EmptyState } from '../ui/EmptyState';
import { useEffect, useState } from 'preact/hooks';
import type { Vault } from '../storage/vault';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { useAudits } from '../ui/audits';
import { scenarioHref } from '../ui/router';
import { type Scenario, scenarioRef } from './model';
import { ScenarioSeverityBadge } from './ScenarioSeverityBadge';
import { StartScreen } from '../audit/StartScreen';
import { LABELS } from '../slides/theme';
import { PageHeader } from '../ui/PageHeader';
import { createScenario, deleteScenario, listScenarios } from './repository';
import { whenSaved } from '../findings/pendingSaves';

const LEVELS = LABELS.en.scenario.levels;

/** Attack scenarios of the current audit. */
export function ScenariosPage({ vault }: { vault: Vault }) {
  const { projects, project } = useAudits(vault);
  const projectId = project?.id ?? null;
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [toDelete, setToDelete] = useState<Scenario | null>(null);

  useEffect(() => {
    if (!projectId) return;
    void whenSaved().then(() => listScenarios(vault, projectId).then(setScenarios));
  }, [vault, projectId]);

  if (!projects) return <p aria-busy="true">Loading…</p>;
  if (!project) return <StartScreen vault={vault} />;

  const add = async () => {
    if (!projectId) return;
    const s = await createScenario(vault, projectId);
    location.hash = scenarioHref(s.id);
  };
  const remove = async (s: Scenario) => {
    await deleteScenario(vault, s.id);
    setToDelete(null);
    setScenarios(scenarios.filter((x) => x.id !== s.id));
  };

  return (
    <section aria-labelledby="scenarios-title">
      <PageHeader
        id="scenarios-title"
        title="Attack scenarios"
        summary="Chain vulnerabilities and techniques into the path an attacker would follow. The worst scenario sets the audit’s security level."
        actions={
          <button type="button" class="primary" onClick={() => void add()}>
            + New scenario
          </button>
        }
      />
      {scenarios.length === 0 ? (
        <EmptyState title="No scenarios in this audit yet">
          <p>
            Start one with <strong>+ New scenario</strong>, then add its steps: vulnerabilities of
            this audit or free techniques (with an optional MITRE ATT&amp;CK id). Mark the steps
            whose fix breaks the chain.
          </p>
        </EmptyState>
      ) : (
        <div class="table-wrap">
          <table class="findings-table">
            <thead>
              <tr>
                <th scope="col">Ref</th>
                <th scope="col">Title</th>
                <th scope="col">Severity</th>
                <th scope="col">Exploitability</th>
                <th scope="col">Impact</th>
                <th scope="col">Steps</th>
                <th scope="col">
                  <span class="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {scenarios.map((s) => (
                <tr key={s.id}>
                  <td class="ref">{scenarioRef(s)}</td>
                  <td>
                    <a href={scenarioHref(s.id)}>{s.title || 'Untitled scenario'}</a>
                  </td>
                  <td>
                    <ScenarioSeverityBadge scenario={s} />
                  </td>
                  <td>{s.exploitability ? LEVELS.exploitability[s.exploitability] : '—'}</td>
                  <td>{s.impact ? LEVELS.impact[s.impact] : '—'}</td>
                  <td>
                    {s.steps.length}{' '}
                    {s.stepsUnordered && (
                      <span
                        class="badge order-check"
                        title="Imported: put the steps in attack order"
                      >
                        order to check
                      </span>
                    )}
                  </td>
                  <td class="actions">
                    <button
                      type="button"
                      class="small quiet danger"
                      aria-label={`Delete ${scenarioRef(s)}`}
                      onClick={() => setToDelete(s)}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {toDelete && (
        <DeleteScenarioDialog
          scenario={toDelete}
          onCancel={() => setToDelete(null)}
          onConfirm={() => void remove(toDelete)}
        />
      )}
    </section>
  );
}

export function DeleteScenarioDialog(props: {
  scenario: Scenario;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = scenarioRef(props.scenario);
  return (
    <ConfirmDialog
      title={`Delete ${ref}?`}
      confirmLabel="Delete scenario"
      danger
      onConfirm={props.onConfirm}
      onCancel={props.onCancel}
    >
      <p>
        <strong>{props.scenario.title || 'Untitled scenario'}</strong> will be deleted. Its
        vulnerabilities are kept. This cannot be undone.
      </p>
    </ConfirmDialog>
  );
}
