import { useEffect, useState } from 'preact/hooks';
import { selectAudit } from '../ui/audits';
import type { Severity } from '../cvss/cvss31';
import { hasEnvironmental } from '../cvss/environmental';
import { CvssCalculator } from '../cvss/CvssCalculator';
import { EvidencePanel } from '../evidence/EvidencePanel';
import { LinkedRecommendations } from '../recommendations/LinkedRecommendations';
import { UsedInScenarios } from '../scenarios/UsedInScenarios';
import { SlidePreview } from '../slides/SlidePreview';
import { whenSaved } from './pendingSaves';
import type { Vault } from '../storage/vault';
import { LinesField, OptionalField, RichTextField, StepsField } from '../ui/fields';
import {
  cvssSeverity,
  DEFAULT_CVSS,
  findingCvss,
  type Finding,
  findingProblems,
  findingRef,
  type Project,
  SEVERITIES,
  findingSeverity,
  isCvssRated,
  severityLabel,
} from './model';
import { allCategories, type Category } from './categories';
import { DeleteFindingDialog } from './DeleteFindingDialog';
import { deleteFinding, getFinding, recategorize, saveFinding } from './repository';
import { useAutosave } from './useAutosave';
import { FormSection } from '../ui/FormSection';
import { PageHeader } from '../ui/PageHeader';
import { SAVE_TEXT } from '../ui/saveText';
import { SeverityBadge } from '../ui/SeverityBadge';
import { SaveToLibraryButton } from './SaveToLibraryButton';
import { FindingNavigation } from './FindingNavigation';
import { RetestFields } from './RetestFields';
import { TextArea } from '../ui/textLang';

/** Loads a finding, then shows the editor. */
export function FindingEditorPage({ vault, id }: { vault: Vault; id: string }) {
  const [finding, setFinding] = useState<Finding | null | undefined>(undefined);
  useEffect(() => {
    void getFinding(vault, id).then((f) => {
      if (f) selectAudit(f.projectId);
      setFinding(f ?? null);
    });
  }, [vault, id]);

  if (finding === undefined) return <p aria-busy="true">Loading…</p>;
  if (finding === null) {
    return (
      <div class="panel" role="alert">
        <h2>Vulnerability not found</h2>
        <p>
          It may have been deleted. <a href="#/vulnerabilities">Back to vulnerabilities</a>
        </p>
      </div>
    );
  }
  return <FindingEditor key={finding.id} vault={vault} initial={finding} />;
}

function FindingEditor({ vault, initial }: { vault: Vault; initial: Finding }) {
  const [f, setF] = useState(initial);
  const [statusProblems, setStatusProblems] = useState<string[]>([]);
  const [askDelete, setAskDelete] = useState(false);
  const autosave = useAutosave(f, (value) => saveFinding(vault, value));
  const status = autosave.status;
  const update = (patch: Partial<Finding>) => setF((prev) => ({ ...prev, ...patch }));

  const cvss = findingCvss(f);
  const score = cvss.score;
  const severity = findingSeverity(f);
  const rated = isCvssRated(f);
  const override = f.severityOverride;

  const setStatus = (next: Finding['status']) => {
    const problems = next === 'validated' ? findingProblems(f) : [];
    setStatusProblems(problems);
    if (!problems.length) update({ status: next });
  };

  return (
    <>
      <PageHeader
        id="finding-heading"
        reference={findingRef(f)}
        title={f.title || 'Untitled vulnerability'}
        back={{ href: '#/vulnerabilities', label: 'Vulnerabilities' }}
        meta={
          <>
            <SeverityBadge
              severity={severity}
              score={rated ? score.toFixed(1) : undefined}
              testId="finding-severity"
            />
            {override?.justification.trim() && <span class="muted">Severity overridden</span>}
            <span class="muted" role="status" data-testid="save-status">
              {SAVE_TEXT[status]}
            </span>
            <UsedInScenarios vault={vault} projectId={f.projectId} findingId={f.id} />
          </>
        }
        actions={
          <>
            <FindingNavigation vault={vault} finding={f} />
            <SaveToLibraryButton vault={vault} finding={f} />
            <button type="button" class="quiet danger" onClick={() => setAskDelete(true)}>
              Delete vulnerability
            </button>
          </>
        }
      />
      <div class="editor-layout">
        <article class="editor" aria-labelledby="finding-heading">
          <FormSection title="Vulnerability">
            <div class="field">
              <label for="f-title">Title</label>
              <input
                id="f-title"
                type="text"
                value={f.title}
                onInput={(e) => update({ title: e.currentTarget.value })}
              />
            </div>
            <div class="fields-2">
              <CategoryField vault={vault} finding={f} original={initial} onChange={setF} />

              <div class="field">
                <label for="f-status">Status</label>
                <select
                  id="f-status"
                  value={f.status}
                  aria-describedby="f-status-errors"
                  onChange={(e) => setStatus(e.currentTarget.value as Finding['status'])}
                >
                  <option value="draft">Draft</option>
                  <option value="validated">Validated</option>
                </select>
                <div id="f-status-errors" role="alert">
                  {statusProblems.length > 0 && (
                    <ul class="errors">
                      {statusProblems.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
            <OptionalField
              label="Affected assets"
              filled={f.assets.length > 0}
              onClear={() => update({ assets: [] })}
            >
              <LinesField
                id="f-assets"
                label="Affected assets"
                labelHidden
                hint="One per line: hosts, URLs, applications."
                value={f.assets}
                onChange={(assets) => update({ assets })}
              />
            </OptionalField>
            <OptionalField
              label="Description"
              filled={!!f.description.trim()}
              onClear={() => update({ description: '' })}
            >
              <RichTextField
                id="f-description"
                label="Description"
                labelHidden
                value={f.description}
                onChange={(description) => update({ description })}
              />
            </OptionalField>
            <OptionalField
              label="Impact"
              filled={!!f.impact.trim()}
              onClear={() => update({ impact: '' })}
            >
              <RichTextField
                id="f-impact"
                label="Impact"
                labelHidden
                value={f.impact}
                onChange={(impact) => update({ impact })}
              />
            </OptionalField>
            <OptionalField
              label="Steps to reproduce"
              filled={f.steps.some((step) => step.trim())}
              onClear={() => update({ steps: [] })}
            >
              <StepsField labelHidden value={f.steps} onChange={(steps) => update({ steps })} />
            </OptionalField>
            <OptionalField
              label="References"
              filled={f.references.length > 0}
              onClear={() => update({ references: [] })}
            >
              <LinesField
                id="f-references"
                label="References"
                labelHidden
                hint="One per line. Links are stored as text and never opened by PwnPoint."
                value={f.references}
                onChange={(references) => update({ references })}
              />
            </OptionalField>
          </FormSection>

          <FormSection title="Severity">
            <CvssCalculator
              value={f.cvss}
              rated={rated}
              onChange={(cvss) => update({ cvss, cvssRated: true })}
              onClear={() => update({ cvss: { ...DEFAULT_CVSS }, cvssRated: false })}
              env={f.cvssEnv}
              onEnvChange={(env) =>
                setF((prev) => {
                  const next = { ...prev };
                  if (hasEnvironmental(env)) next.cvssEnv = env;
                  else delete next.cvssEnv;
                  return next;
                })
              }
            />

            <div class="field">
              <label class="checkbox">
                <input
                  type="checkbox"
                  checked={!!override}
                  onChange={(e) => {
                    const next = { ...f };
                    if (e.currentTarget.checked) {
                      next.severityOverride = { severity: cvssSeverity(f), justification: '' };
                    } else {
                      delete next.severityOverride;
                    }
                    setF(next);
                  }}
                />
                Override the severity
                {override && rated ? ` (CVSS says ${severityLabel(cvssSeverity(f))})` : ''}
              </label>
              {override && (
                <div class="stack narrow">
                  <label for="f-override-severity">Severity shown on slides</label>
                  <select
                    id="f-override-severity"
                    value={override.severity}
                    onChange={(e) =>
                      update({
                        severityOverride: {
                          ...override,
                          severity: e.currentTarget.value as Severity,
                        },
                      })
                    }
                  >
                    {SEVERITIES.map((s) => (
                      <option key={s} value={s}>
                        {severityLabel(s)}
                      </option>
                    ))}
                  </select>
                  <label for="f-override-why">Justification (required)</label>
                  <TextArea
                    id="f-override-why"
                    rows={2}
                    value={override.justification}
                    aria-invalid={!override.justification.trim()}
                    aria-describedby="f-override-why-hint"
                    onInput={(e) =>
                      update({
                        severityOverride: { ...override, justification: e.currentTarget.value },
                      })
                    }
                  />
                  <p
                    id="f-override-why-hint"
                    class={override.justification.trim() ? 'hint' : 'hint warning'}
                  >
                    {override.justification.trim()
                      ? 'The override is applied.'
                      : 'The override is ignored until you explain it.'}
                  </p>
                </div>
              )}
            </div>
          </FormSection>

          <FormSection title="Evidence">
            <EvidencePanel vault={vault} finding={f} />
            <OptionalField
              label="Caption for all the evidence"
              filled={!!f.evidenceCaption?.trim()}
              onClear={() =>
                setF((prev) => {
                  const { evidenceCaption: _gone, ...rest } = prev;
                  return rest;
                })
              }
            >
              <div class="field">
                <label for="f-evidence-caption" class="visually-hidden">
                  Caption for all the evidence
                </label>
                <input
                  id="f-evidence-caption"
                  type="text"
                  maxLength={1000}
                  value={f.evidenceCaption ?? ''}
                  aria-describedby="f-evidence-caption-hint"
                  onInput={(e) => update({ evidenceCaption: e.currentTarget.value })}
                />
                <p class="hint" id="f-evidence-caption-hint">
                  Shown under the screenshots on the slides, in addition to each image's own
                  caption.
                </p>
              </div>
            </OptionalField>
          </FormSection>

          <FormSection title="Remediation">
            <LinkedRecommendations vault={vault} finding={f} />
            <RetestFields finding={f} onChange={setF} />
          </FormSection>

          <FormSection
            title="Private notes"
            hint="For you and your team: never on slides or in exports."
          >
            <div class="field">
              <label for="f-notes" class="visually-hidden">
                Private notes
              </label>
              <TextArea
                id="f-notes"
                rows={3}
                value={f.notes ?? ''}
                onInput={(e) => {
                  const notes = e.currentTarget.value;
                  setF((prev) => {
                    const { notes: _old, ...rest } = prev;
                    return notes ? { ...rest, notes } : rest;
                  });
                }}
              />
            </div>
          </FormSection>

          {askDelete && (
            <DeleteFindingDialog
              finding={f}
              onCancel={() => setAskDelete(false)}
              onConfirm={() => {
                autosave.cancel(); // otherwise the pending save would bring it back
                // A save already on its way would bring it back too: wait for it.
                void whenSaved()
                  .then(() => deleteFinding(vault, f.id))
                  .then(() => {
                    location.hash = '#/vulnerabilities';
                  });
              }}
            />
          )}
        </article>
        <aside class="editor-aside">
          <SlidePreview vault={vault} finding={f} />
        </aside>
      </div>
    </>
  );
}

/**
 * The finding's category. Changing it renumbers the finding in the new category; going back to
 * the category it had when the editor opened gives its old number back.
 */
function CategoryField(props: {
  vault: Vault;
  finding: Finding;
  original: Finding;
  onChange: (update: (prev: Finding) => Finding) => void;
}) {
  const { vault, finding, original } = props;
  const [categories, setCategories] = useState<Category[]>(allCategories(undefined));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    void vault
      .get<Project>('projects', finding.projectId)
      .then((p) => setCategories(allCategories(p?.categories)));
  }, [vault, finding.projectId]);

  const change = async (code: string) => {
    const before = findingRef(finding);
    setBusy(true);
    try {
      const next = await recategorize(vault, finding, code || undefined, original);
      props.onChange((prev) => {
        const { category: _old, ...rest } = prev;
        return { ...rest, ...next };
      });
      const after = findingRef(next);
      setMessage(
        original.ref
          ? `Category changed. The reference stays ${original.ref}.`
          : after === findingRef(original)
            ? `Back to ${after}.`
            : `Renumbered ${before} → ${after}. ${before} will not be reused.`,
      );
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'The category could not be changed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="field">
      <label for="f-category">Category</label>
      <select
        id="f-category"
        value={finding.category ?? ''}
        disabled={busy}
        aria-describedby="f-category-hint"
        onChange={(e) => void change(e.currentTarget.value)}
      >
        <option value="">None (VLN.NN)</option>
        {categories.map((c) => (
          <option key={c.code} value={c.code}>
            {c.code}: {c.name}
          </option>
        ))}
        {finding.category && !categories.some((c) => c.code === finding.category) && (
          <option value={finding.category}>{finding.category}</option>
        )}
      </select>
      <p id="f-category-hint" class="hint">
        Changing the category gives the vulnerability the next number in that category.
      </p>
      <p role="status" class="muted" data-testid="category-status">
        {message}
      </p>
    </div>
  );
}
