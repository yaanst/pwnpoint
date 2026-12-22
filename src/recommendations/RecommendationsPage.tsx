import { useEffect, useRef, useState } from 'preact/hooks';
import { allCategories } from '../findings/categories';
import { CategoriesDialog } from '../findings/CategoriesDialog';
import { type Finding, findingRef } from '../findings/model';
import { whenSaved } from '../findings/pendingSaves';
import { listFindings } from '../findings/repository';
import type { Vault } from '../storage/vault';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { upsertAudit, useAudits } from '../ui/audits';
import { StartScreen } from '../audit/StartScreen';
import { CategoryMenu } from '../ui/CategoryMenu';
import { EmptyState } from '../ui/EmptyState';
import { PageHeader } from '../ui/PageHeader';
import { recommendationHref } from '../ui/router';
import {
  CRITERION_INFO,
  QUADRANT_NAMES,
  quadrantOf,
  type Recommendation,
  recommendationRef,
  sortForPlan,
} from './model';
import { createRecommendation, deleteRecommendation, listRecommendations } from './repository';

/** Recommendations of the current audit, in action-plan order. */
export function RecommendationsPage({ vault }: { vault: Vault }) {
  const { projects, project } = useAudits(vault);
  const projectId = project?.id ?? null;
  const [recs, setRecs] = useState<Recommendation[]>([]);
  const [findings, setFindings] = useState<Map<string, Finding>>(new Map());
  const [editCategories, setEditCategories] = useState(false);
  const [toDelete, setToDelete] = useState<Recommendation | null>(null);
  const [message, setMessage] = useState('');

  const shownAudit = useRef(projectId);
  useEffect(() => {
    if (shownAudit.current !== projectId) {
      shownAudit.current = projectId;
      setMessage('');
    }
    if (!projectId) return;
    void whenSaved().then(async () => {
      setRecs(sortForPlan(await listRecommendations(vault, projectId)));
      setFindings(new Map((await listFindings(vault, projectId)).map((f) => [f.id, f])));
    });
  }, [vault, projectId]);

  if (!projects) return <p aria-busy="true">Loading…</p>;
  if (!project) return <StartScreen vault={vault} />;
  const categories = allCategories(project?.recommendationCategories, 'recommendation');

  const add = async (category: string) => {
    if (!projectId) return;
    const r = await createRecommendation(vault, projectId, category ? { category } : {});
    location.hash = recommendationHref(r.id);
  };
  const remove = async (r: Recommendation) => {
    await deleteRecommendation(vault, r.id);
    setToDelete(null);
    setRecs(recs.filter((x) => x.id !== r.id));
    setMessage(`${recommendationRef(r)} deleted.`);
  };

  return (
    <section aria-labelledby="recommendations-title">
      <PageHeader
        id="recommendations-title"
        title="Recommendations"
        summary="Remediation actions, each linked to the vulnerabilities it addresses and rated for the action plan."
        actions={
          <>
            <button type="button" class="quiet" onClick={() => setEditCategories(true)}>
              Categories…
            </button>
            <div class="split-button">
              <button type="button" class="primary" onClick={() => void add('')}>
                + New recommendation
              </button>
              <CategoryMenu
                label="New recommendation in a category"
                prefix="REC"
                categories={categories}
                onPick={(code) => void add(code)}
              />
            </div>
          </>
        }
      />
      <p role="status" class="muted">
        {message}
      </p>
      {recs.length === 0 ? (
        <EmptyState title="No recommendations in this audit yet">
          <p>
            Add one with <strong>+ New recommendation</strong>, or from a vulnerability’s editor.
            Rate its complexity, workload, cost and priority to place it in the action plan.
          </p>
        </EmptyState>
      ) : (
        <div class="table-wrap">
          <table class="findings-table">
            <thead>
              <tr>
                <th scope="col">Ref</th>
                <th scope="col">Title</th>
                <th scope="col">Vulnerabilities</th>
                <th scope="col">Priority</th>
                <th scope="col">Action plan</th>
                <th scope="col">
                  <span class="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {recs.map((r) => {
                const ref = recommendationRef(r);
                const q = quadrantOf(r);
                const refs = r.findingIds
                  .map((id) => findings.get(id))
                  .filter((f): f is Finding => !!f)
                  .map(findingRef)
                  .sort();
                return (
                  <tr key={r.id} data-testid={`row-${ref}`}>
                    <td class="ref">{ref}</td>
                    <td>
                      <a href={recommendationHref(r.id)}>
                        {r.title || <em>Untitled recommendation</em>}
                      </a>
                    </td>
                    <td>
                      {refs.length ? (
                        <span class="ref">{refs.join(', ')}</span>
                      ) : (
                        <span class="badge state needs-action">Not linked</span>
                      )}
                    </td>
                    <td>
                      {r.priority
                        ? `${r.priority} – ${CRITERION_INFO.priority.levels[r.priority]}`
                        : '—'}
                    </td>
                    <td>
                      {q ? QUADRANT_NAMES[q] : <span class="badge not-rated">Not rated</span>}
                    </td>
                    <td class="actions">
                      <button
                        type="button"
                        class="small quiet danger"
                        aria-label={`Delete ${ref}`}
                        onClick={() => setToDelete(r)}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {editCategories && (
        <CategoriesDialog
          vault={vault}
          project={project}
          items={recs}
          kind="recommendation"
          onChange={upsertAudit}
          onClose={() => setEditCategories(false)}
        />
      )}
      {toDelete && (
        <DeleteRecommendationDialog
          recommendation={toDelete}
          onCancel={() => setToDelete(null)}
          onConfirm={() => void remove(toDelete)}
        />
      )}
    </section>
  );
}

export function DeleteRecommendationDialog(props: {
  recommendation: Recommendation;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = recommendationRef(props.recommendation);
  return (
    <ConfirmDialog
      title={`Delete ${ref}?`}
      confirmLabel="Delete recommendation"
      danger
      onConfirm={props.onConfirm}
      onCancel={props.onCancel}
    >
      <p>
        <strong>{props.recommendation.title || 'Untitled recommendation'}</strong> will be deleted
        from this browser. The vulnerabilities it addresses are kept. This cannot be undone.
      </p>
      <p>The number {ref} will not be reused.</p>
    </ConfirmDialog>
  );
}
