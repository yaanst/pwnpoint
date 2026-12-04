import { EmptyState } from '../ui/EmptyState';
import { useEffect, useState } from 'preact/hooks';
import type { Vault } from '../storage/vault';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { useAudits } from '../ui/audits';
import { scenarioHref } from '../ui/router';
import { type Scenario, scenarioRef } from './model';
import { createScenario, deleteScenario, listScenarios } from './repository';
import { whenSaved } from '../findings/pendingSaves';

/** Attack scenarios of the current project. */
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
    <section class="panel" aria-labelledby="scenarios-title">
      <h2 id="scenarios-title">Attack scenarios</h2>
      <p class="muted">
        Chain vulnerabilities and techniques into the path an attacker would follow, shown as a flow
        on one slide.
      </p>
      {projects.length === 0 || !projectId ? (
        <EmptyState title="No audit yet">
          <p>
            Create an audit on the <a href="#/vulnerabilities">Vulnerabilities</a> page first, then
            come back to chain its vulnerabilities.
          </p>
        </EmptyState>
      ) : (
        <>
          <div class="row toolbar">
            <button type="button" class="primary" onClick={() => void add()}>
              + New scenario
            </button>
          </div>
          {scenarios.length === 0 ? (
            <EmptyState title="No scenarios in this audit yet">
              <p>
                Start one with <strong>+ New scenario</strong>, then add its steps: vulnerabilities
                of this project or free techniques (with an optional MITRE ATT&amp;CK id). Mark the
                steps whose fix breaks the chain.
              </p>
            </EmptyState>
          ) : (
            <table class="findings-table">
              <thead>
                <tr>
                  <th scope="col">Ref</th>
                  <th scope="col">Title</th>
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
                      {s.steps.length}
                      {s.stepsUnordered && (
                        <span
                          class="badge order-check"
                          title="Imported: put the steps in attack order"
                        >
                          order to check
                        </span>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        class="small danger"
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
          )}
        </>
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
