import { useEffect, useRef, useState } from 'preact/hooks';
import type { Vault } from '../storage/vault';
import { StartScreen } from '../audit/StartScreen';
import { LibraryPicker } from '../library/LibraryPicker';
import { upsertAudit, useAudits } from '../ui/audits';
import { CategoryMenu } from '../ui/CategoryMenu';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { EmptyState } from '../ui/EmptyState';
import { PageHeader } from '../ui/PageHeader';
import { plural } from '../ui/plural';
import { SeverityBadge } from '../ui/SeverityBadge';
import { on } from '../ui/events';
import { findingHref } from '../ui/router';
import { allCategories, type Category } from './categories';
import { CategoriesDialog } from './CategoriesDialog';
import { DeleteFindingDialog } from './DeleteFindingDialog';
import { ImportScanButton } from '../import/ScanDialog';
import { whenSaved } from './pendingSaves';
import { localToday } from '../util/today';
import {
  findingCvss,
  filterFindings,
  type Finding,
  type FindingFilter,
  findingProblems,
  findingRef,
  type FindingStatus,
  NO_CATEGORY,
  RETEST_LABELS,
  RETEST_RESULTS,
  type RetestResult,
  type SeverityView,
  severityLabel,
  SEVERITY_VIEWS,
  findingSeverity,
  isCvssRated,
  type ListSort,
  sortFindings,
  sortForReport,
  type SortKey,
  STATUSES,
} from './model';
import {
  createFinding,
  deleteFinding,
  getFinding,
  duplicateFinding,
  listFindings,
  saveFinding,
} from './repository';

/** The column the list was last sorted by, kept while the app is open (back from the editor). */
let lastSort: ListSort | null = null;

export function FindingsPage({ vault }: { vault: Vault }) {
  const [sort, setSort] = useState<ListSort | null>(lastSort);
  const { projects, project } = useAudits(vault);
  const projectId = project?.id ?? null;
  const [findings, setFindings] = useState<Finding[]>([]);
  const [filter, setFilter] = useState<FindingFilter>({});
  const [toDelete, setToDelete] = useState<Finding | null>(null);
  const [message, setMessage] = useState('');
  const [editCategories, setEditCategories] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [bulkDelete, setBulkDelete] = useState(false);
  const [pickLibrary, setPickLibrary] = useState(false);

  const reload = async (id: string | null = projectId) => {
    await whenSaved(); // e.g. the editor's last autosave when coming back to the list
    setFindings(id ? sortForReport(await listFindings(vault, id)) : []);
  };

  useEffect(() => on('audit-imported', () => void reload()), [vault, projectId]);

  // Another audit chosen in the header: start from a clean toolbar.
  const shownAudit = useRef(projectId);
  useEffect(() => {
    if (shownAudit.current !== projectId) {
      shownAudit.current = projectId;
      setMessage('');
      setFilter({});
      setSelected(new Set());
    }
    void reload(projectId);
  }, [vault, projectId]);

  if (!projects) return <p aria-busy="true">Loading…</p>;
  if (!project) return <StartScreen vault={vault} />;
  const filteredList = filterFindings(findings, filter);
  const shown = sort ? sortFindings(filteredList, sort) : filteredList;
  const filtered = !!(filter.severity || filter.status || filter.category || filter.text?.trim());
  const categories = allCategories(project?.categories);

  const addFinding = async (category: string) => {
    if (!projectId) return;
    const f = await createFinding(vault, projectId, Date.now(), category || undefined);
    location.hash = findingHref(f.id);
  };

  const duplicate = async (f: Finding) => {
    const copy = await duplicateFinding(vault, f);
    await reload();
    setMessage(`${findingRef(f)} duplicated as ${findingRef(copy)}.`);
  };

  const remove = async (f: Finding) => {
    setToDelete(null);
    await deleteFinding(vault, f.id);
    await reload();
    setMessage(`${findingRef(f)} deleted.`);
  };

  const drafts = findings.filter((f) => f.status === 'draft').length;
  const picked = shown.filter((f) => selected.has(f.id));

  /** Changes every picked vulnerability; those that are not ready stay as they are, and why. */
  const bulkStatus = async (status: FindingStatus) => {
    const refused: string[] = [];
    let changed = 0;
    for (const { id } of picked) {
      // Read again: only the status may change.
      const f = await getFinding(vault, id);
      if (!f || f.status === status) continue;
      if (status === 'validated' && findingProblems(f).length) refused.push(findingRef(f));
      else {
        await saveFinding(vault, { ...f, status });
        changed++;
      }
    }
    await reload();
    setSelected(new Set());
    const done = `${plural(changed, 'vulnerability', 'vulnerabilities')} ${status === 'draft' ? 'back to draft' : 'validated'}.`;
    setMessage(
      refused.length
        ? `${done} Not ready to validate (title or CVSS missing): ${refused.join(', ')}.`
        : done,
    );
  };

  /** Records the same retest result for every picked vulnerability. Notes and dates are kept. */
  const bulkRetest = async (result: RetestResult) => {
    for (const { id } of picked) {
      const f = await getFinding(vault, id);
      if (!f) continue;
      const retest = { date: localToday(), note: '', ...f.retest, result };
      await saveFinding(vault, { ...f, retest });
    }
    await reload();
    setSelected(new Set());
    setMessage(
      `Retest of ${plural(picked.length, 'vulnerability', 'vulnerabilities')}: ${RETEST_LABELS[result]}.`,
    );
  };

  return (
    <section aria-labelledby="findings-title">
      <PageHeader
        id="findings-title"
        title="Vulnerabilities"
        summary={
          findings.length
            ? `${findings.length - drafts} of ${findings.length} validated. Only validated vulnerabilities go in the report.`
            : 'The weaknesses found during the audit, each with its CVSS score and evidence.'
        }
        actions={
          <>
            <button type="button" class="quiet" onClick={() => setEditCategories(true)}>
              Categories…
            </button>
            <button type="button" onClick={() => setPickLibrary(true)}>
              From the library…
            </button>
            <ImportScanButton
              vault={vault}
              project={project}
              onImported={(text) => void reload().then(() => setMessage(text))}
            />
            <div class="split-button">
              <button type="button" class="primary" onClick={() => void addFinding('')}>
                + New vulnerability
              </button>
              {categories.length > 0 && (
                <CategoryMenu
                  label="New vulnerability in a category"
                  prefix="VLN"
                  categories={categories}
                  onPick={(code) => void addFinding(code)}
                />
              )}
            </div>
          </>
        }
      />
      <p role="status" class="muted">
        {message}
      </p>

      {findings.length === 0 ? (
        <EmptyState title="No vulnerabilities in this audit yet">
          <p>
            Add the first one with <strong>+ New vulnerability</strong>, or start from a write-up
            saved in the library, or from a Nessus or Burp Suite file. Paste screenshots with
            Ctrl/Cmd+V: their metadata is removed and you can redact them.
          </p>
        </EmptyState>
      ) : (
        <>
          <div class="row toolbar">
            <Filters filter={filter} categories={categories} onChange={setFilter} />
            {filtered && (
              <button type="button" class="small quiet" onClick={() => setFilter({})}>
                Clear filters
              </button>
            )}
          </div>
          <p class={filtered ? 'muted' : 'visually-hidden'} data-testid="findings-count">
            {filtered
              ? `Showing ${shown.length} of ${findings.length} vulnerabilities`
              : plural(findings.length, 'vulnerability', 'vulnerabilities')}
          </p>
          {picked.length > 0 && (
            <div class="row bulk-bar" role="group" aria-label="Change the selected vulnerabilities">
              <strong>{picked.length} selected</strong>
              <button type="button" class="small" onClick={() => void bulkStatus('validated')}>
                Validate
              </button>
              <button type="button" class="small" onClick={() => void bulkStatus('draft')}>
                Back to draft
              </button>
              <select
                aria-label="Retest result"
                value=""
                onChange={(e) => {
                  const result = e.currentTarget.value as RetestResult | '';
                  if (result) void bulkRetest(result);
                }}
              >
                <option value="">Retest result…</option>
                {RETEST_RESULTS.map((r) => (
                  <option key={r} value={r}>
                    {RETEST_LABELS[r]}
                  </option>
                ))}
              </select>
              <button type="button" class="small danger" onClick={() => setBulkDelete(true)}>
                Delete…
              </button>
              <button type="button" class="small quiet" onClick={() => setSelected(new Set())}>
                Clear selection
              </button>
            </div>
          )}
          {shown.length === 0 ? (
            <p>No vulnerability matches these filters.</p>
          ) : (
            <FindingTable
              findings={shown}
              selected={selected}
              onSelect={setSelected}
              sort={sort}
              onSort={(key) => {
                const next: ListSort = {
                  key,
                  reversed: sort?.key === key ? !sort.reversed : false,
                };
                lastSort = next;
                setSort(next);
              }}
              onDuplicate={(f) => void duplicate(f)}
              onDelete={setToDelete}
            />
          )}
        </>
      )}

      {pickLibrary && (
        <LibraryPicker
          vault={vault}
          project={project}
          onClose={(created) => {
            setPickLibrary(false);
            if (!created?.length) return;
            void reload().then(() =>
              setMessage(
                `${plural(created.length, 'vulnerability', 'vulnerabilities')} added from the library as drafts.`,
              ),
            );
          }}
        />
      )}
      {bulkDelete && (
        <ConfirmDialog
          title={`Delete ${plural(picked.length, 'vulnerability', 'vulnerabilities')}?`}
          confirmLabel="Delete"
          danger
          onCancel={() => setBulkDelete(false)}
          onConfirm={() => {
            void (async () => {
              for (const f of picked) await deleteFinding(vault, f.id);
              setBulkDelete(false);
              setSelected(new Set());
              await reload();
              setMessage(`${plural(picked.length, 'vulnerability', 'vulnerabilities')} deleted.`);
            })();
          }}
        >
          <p>
            {picked.map(findingRef).join(', ')} will be deleted with their screenshots. This cannot
            be undone.
          </p>
        </ConfirmDialog>
      )}
      {editCategories && project && (
        <CategoriesDialog
          vault={vault}
          project={project}
          items={findings}
          onChange={(next) => {
            upsertAudit(next);
            const codes = allCategories(next.categories).map((c) => c.code);
            if (filter.category && filter.category !== NO_CATEGORY) {
              if (!codes.includes(filter.category)) setFilter({ ...filter, category: '' });
            }
          }}
          onClose={() => setEditCategories(false)}
        />
      )}

      {toDelete && (
        <DeleteFindingDialog
          finding={toDelete}
          onCancel={() => setToDelete(null)}
          onConfirm={() => void remove(toDelete)}
        />
      )}
    </section>
  );
}

function Filters({
  filter,
  categories,
  onChange,
}: {
  filter: FindingFilter;
  categories: Category[];
  onChange: (f: FindingFilter) => void;
}) {
  const set = (patch: { text?: string; severity?: string; status?: string; category?: string }) => {
    const merged = { ...filter, ...patch };
    const next: FindingFilter = {};
    if (merged.text) next.text = merged.text;
    if (merged.severity) next.severity = merged.severity as SeverityView;
    if (merged.status) next.status = merged.status as FindingStatus;
    if (merged.category) next.category = merged.category;
    onChange(next);
  };
  return (
    <div class="row filters" role="search" aria-label="Filter vulnerabilities">
      <label for="filter-text">Search</label>
      <input
        id="filter-text"
        type="search"
        placeholder="VLN.NET.03, title, asset…"
        value={filter.text ?? ''}
        onInput={(e) => set({ text: e.currentTarget.value })}
      />
      <label for="filter-severity">Severity</label>
      <select
        id="filter-severity"
        value={filter.severity ?? ''}
        onChange={(e) => set({ severity: e.currentTarget.value })}
      >
        <option value="">All</option>
        {SEVERITY_VIEWS.map((s) => (
          <option key={s} value={s}>
            {severityLabel(s)}
          </option>
        ))}
      </select>
      <label for="filter-category">Category</label>
      <select
        id="filter-category"
        value={filter.category ?? ''}
        onChange={(e) => set({ category: e.currentTarget.value })}
      >
        <option value="">All</option>
        <option value={NO_CATEGORY}>None</option>
        {categories.map((c) => (
          <option key={c.code} value={c.code}>
            {c.code}
          </option>
        ))}
      </select>
      <label for="filter-status">Status</label>
      <select
        id="filter-status"
        value={filter.status ?? ''}
        onChange={(e) => set({ status: e.currentTarget.value })}
      >
        <option value="">All</option>
        {STATUSES.map((s) => (
          <option key={s} value={s}>
            {s === 'draft' ? 'Draft' : 'Validated'}
          </option>
        ))}
      </select>
    </div>
  );
}

/** A column header that sorts the list: first click in the column's natural order, then reversed. */
function SortHeader(props: {
  label: string;
  column: SortKey;
  class?: string;
  sort: ListSort | null;
  onSort: (key: SortKey) => void;
}) {
  const active = props.sort?.key === props.column;
  // Natural orders: references ascending; severity, CVSS and status with what matters first.
  const naturalAscending = props.column === 'ref' || props.column === 'status';
  const ascending = active && naturalAscending !== props.sort?.reversed;
  return (
    <th
      scope="col"
      class={props.class}
      aria-sort={active ? (ascending ? 'ascending' : 'descending') : undefined}
    >
      <button type="button" class="sort-header" onClick={() => props.onSort(props.column)}>
        {props.label}
        <span class="sort-mark" aria-hidden="true">
          {active ? (ascending ? '▲' : '▼') : '↕'}
        </span>
      </button>
    </th>
  );
}

function FindingTable(props: {
  findings: Finding[];
  selected: ReadonlySet<string>;
  onSelect: (ids: ReadonlySet<string>) => void;
  sort: ListSort | null;
  onSort: (key: SortKey) => void;
  onDuplicate: (f: Finding) => void;
  onDelete: (f: Finding) => void;
}) {
  const all = props.findings.every((f) => props.selected.has(f.id));
  const some = props.findings.some((f) => props.selected.has(f.id));
  return (
    <div class="table-wrap">
      <table class="findings-table">
        <thead>
          <tr>
            <th scope="col" class="pick">
              <input
                type="checkbox"
                aria-label="Select every vulnerability shown"
                checked={all}
                indeterminate={some && !all}
                onChange={(e) =>
                  props.onSelect(
                    new Set(e.currentTarget.checked ? props.findings.map((f) => f.id) : []),
                  )
                }
              />
            </th>
            <SortHeader label="Ref" column="ref" {...props} />
            <th scope="col">Title</th>
            <SortHeader label="Severity" column="severity" {...props} />
            <SortHeader label="CVSS" column="cvss" class="num" {...props} />
            <SortHeader label="Status" column="status" {...props} />
            <th scope="col">
              <span class="visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {props.findings.map((f) => {
            const severity = findingSeverity(f);
            const ref = findingRef(f);
            return (
              <tr key={f.id} class={`edge-${severity.toLowerCase()}`} data-testid={`row-${ref}`}>
                <td class="pick">
                  <input
                    type="checkbox"
                    aria-label={`Select ${ref}`}
                    checked={props.selected.has(f.id)}
                    onChange={(e) => {
                      const next = new Set(props.selected);
                      if (e.currentTarget.checked) next.add(f.id);
                      else next.delete(f.id);
                      props.onSelect(next);
                    }}
                  />
                </td>
                <td class="ref">{ref}</td>
                <td>
                  <a href={findingHref(f.id)}>{f.title || <em>Untitled vulnerability</em>}</a>
                </td>
                <td>
                  <SeverityBadge severity={severity} />
                </td>
                <td class="num">{isCvssRated(f) ? findingCvss(f).score.toFixed(1) : '—'}</td>
                <td>
                  {f.status === 'draft' ? (
                    <span class="badge state needs-action">Draft</span>
                  ) : (
                    'Validated'
                  )}
                  {f.retest && (
                    <>
                      {' '}
                      <span class={`badge state${f.retest.result === 'fixed' ? ' good' : ''}`}>
                        {RETEST_LABELS[f.retest.result]}
                      </span>
                    </>
                  )}
                </td>
                <td class="actions">
                  <button
                    type="button"
                    class="small quiet"
                    aria-label={`Duplicate ${ref}`}
                    onClick={() => props.onDuplicate(f)}
                  >
                    Duplicate
                  </button>
                  <button
                    type="button"
                    class="small quiet danger"
                    aria-label={`Delete ${ref}`}
                    onClick={() => props.onDelete(f)}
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
  );
}
