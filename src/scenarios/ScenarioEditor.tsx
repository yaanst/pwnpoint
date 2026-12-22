import { useEffect, useMemo, useState } from 'preact/hooks';
import { selectAudit } from '../ui/audits';
import type { Finding } from '../findings/model';
import { listFindings } from '../findings/repository';
import { useAutosave } from '../findings/useAutosave';
import { whenSaved } from '../findings/pendingSaves';
import type { Vault } from '../storage/vault';
import { RichTextField } from '../ui/fields';
import { FormSection } from '../ui/FormSection';
import { PageHeader } from '../ui/PageHeader';
import { SAVE_TEXT } from '../ui/saveText';
import { ScenarioSeverityBadge } from './ScenarioSeverityBadge';
import { FindingPicker } from './FindingPicker';
import { findingStep, type Scenario, scenarioProblems, scenarioRef, techniqueStep } from './model';
import { RatingFields } from './RatingFields';
import { deleteScenario, getScenario, newStepId, saveScenario } from './repository';
import { DeleteScenarioDialog } from './ScenariosPage';
import { ScenarioPreview } from './ScenarioPreview';
import { StepList } from './StepList';

export function ScenarioEditorPage({ vault, id }: { vault: Vault; id: string }) {
  const [scenario, setScenario] = useState<Scenario | null | undefined>(undefined);
  const [findings, setFindings] = useState<Finding[] | null>(null);
  useEffect(() => {
    void getScenario(vault, id).then(async (s) => {
      setScenario(s ?? null);
      if (s) selectAudit(s.projectId);
      if (s) setFindings(await listFindings(vault, s.projectId));
    });
  }, [vault, id]);

  if (scenario === undefined || (scenario && !findings)) return <p aria-busy="true">Loading…</p>;
  if (scenario === null) {
    return (
      <div class="panel" role="alert">
        <h2>Scenario not found</h2>
        <p>
          It may have been deleted. <a href="#/scenarios">Back to scenarios</a>
        </p>
      </div>
    );
  }
  return (
    <ScenarioEditor key={scenario.id} vault={vault} initial={scenario} findings={findings ?? []} />
  );
}

function ScenarioEditor({
  vault,
  initial,
  findings,
}: {
  vault: Vault;
  initial: Scenario;
  findings: Finding[];
}) {
  const [s, setS] = useState(initial);
  const [askDelete, setAskDelete] = useState(false);
  const autosave = useAutosave(s, (value) => saveScenario(vault, value));
  const update = (patch: Partial<Scenario>) => setS((prev) => ({ ...prev, ...patch }));
  const byId = useMemo(() => new Map(findings.map((f) => [f.id, f])), [findings]);
  // The order of the steps has its own notice, with the button that settles it.
  const { stepsUnordered: _shown, ...checked } = s;
  const problems = scenarioProblems(checked, byId);
  const sorted = useMemo(() => [...findings].sort((a, b) => a.number - b.number), [findings]);

  return (
    <>
      <PageHeader
        id="scenario-heading"
        reference={scenarioRef(s)}
        title={s.title || 'Untitled scenario'}
        back={{ href: '#/scenarios', label: 'Scenarios' }}
        meta={
          <>
            <ScenarioSeverityBadge scenario={s} />
            <span class="muted" role="status" data-testid="save-status">
              {SAVE_TEXT[autosave.status]}
            </span>
          </>
        }
        actions={
          <button type="button" class="quiet danger" onClick={() => setAskDelete(true)}>
            Delete scenario
          </button>
        }
      />
      <div class="editor-layout">
        <article class="editor" aria-labelledby="scenario-heading">
          <FormSection title="Scenario">
            <div class="field">
              <label for="s-title">Title</label>
              <input
                id="s-title"
                type="text"
                placeholder="e.g. From the guest Wi-Fi to domain admin"
                value={s.title}
                onInput={(e) => update({ title: e.currentTarget.value })}
              />
            </div>
            <div class="fields-2">
              <div class="field">
                <label for="s-start">Starting position</label>
                <input
                  id="s-start"
                  type="text"
                  placeholder="e.g. Unauthenticated, on the guest Wi-Fi"
                  value={s.start}
                  onInput={(e) => update({ start: e.currentTarget.value })}
                />
              </div>
              <div class="field">
                <label for="s-goal">Goal</label>
                <input
                  id="s-goal"
                  type="text"
                  placeholder="e.g. Domain admin"
                  value={s.goal}
                  onInput={(e) => update({ goal: e.currentTarget.value })}
                />
              </div>
            </div>
            <RichTextField
              id="s-context"
              label="Description"
              rows={3}
              value={s.context}
              onChange={(context) => update({ context })}
            />
          </FormSection>

          <FormSection title="Attack path">
            {s.steps.length === 0 && (
              <p class="muted">
                Add the vulnerabilities and techniques in the order the attacker uses them.
              </p>
            )}
            {s.stepsUnordered && (
              <div class="todo" data-testid="steps-unordered">
                <p>
                  These steps were imported in the order of the file, which is not an attack order.
                  Put them in the order the attacker uses them, then confirm.
                </p>
                <button
                  type="button"
                  class="small"
                  onClick={() =>
                    setS((prev) => {
                      const { stepsUnordered: _done, ...rest } = prev;
                      return rest;
                    })
                  }
                >
                  The order is right
                </button>
              </div>
            )}
            <div class="scenario-route">
              <p class="route-end">{s.start.trim() || 'Starting position'}</p>
              <StepList steps={s.steps} findings={byId} onChange={(steps) => update({ steps })} />
              <p class="route-end goal">{s.goal.trim() || 'Goal'}</p>
            </div>
            <div class="row add-step">
              <FindingPicker
                findings={sorted}
                onPick={(f) => update({ steps: [...s.steps, findingStep(newStepId(), f.id)] })}
              />
              <button
                type="button"
                class="small"
                onClick={() => update({ steps: [...s.steps, techniqueStep(newStepId())] })}
              >
                + Add technique
              </button>
            </div>
            {problems.length > 0 && (
              <div class="todo" data-testid="scenario-problems">
                <p>Before the report:</p>
                <ul>
                  {problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            )}
          </FormSection>

          <FormSection title="Rating">
            <RatingFields scenario={s} findings={byId} onChange={update} />
          </FormSection>
        </article>
        <aside class="editor-aside">
          <ScenarioPreview vault={vault} scenario={s} findings={findings} />
        </aside>
        {askDelete && (
          <DeleteScenarioDialog
            scenario={s}
            onCancel={() => setAskDelete(false)}
            onConfirm={() => {
              autosave.cancel();
              // A save already on its way would bring it back too: wait for it.
              void whenSaved()
                .then(() => deleteScenario(vault, s.id))
                .then(() => {
                  location.hash = '#/scenarios';
                });
            }}
          />
        )}
      </div>
    </>
  );
}
