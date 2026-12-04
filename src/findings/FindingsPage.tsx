import { useEffect, useRef, useState } from 'preact/hooks';
import { OpenMissionButton } from '../backup/OpenMission';
import { ImportExcelButton } from '../import/ImportDialog';
import { ProjectExport } from '../export/ProjectExport';
import type { Vault } from '../storage/vault';
import { refreshAudits, selectAudit, setAuditMessage, upsertAudit, useAudits } from '../ui/audits';
import { EmptyState } from '../ui/EmptyState';
import { OnboardingTip } from '../ui/OnboardingTip';
import { on } from '../ui/events';
import { findingHref } from '../ui/router';
import { allCategories, type Category } from './categories';
import { CategoriesDialog } from './CategoriesDialog';
import { DeleteFindingDialog } from './DeleteFindingDialog';
import { whenSaved } from './pendingSaves';
import {
  findingCvss,
  filterFindings,
  type Finding,
  type FindingFilter,
  findingRef,
  type FindingStatus,
  NO_CATEGORY,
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
  createProject,
  deleteFinding,
  duplicateFinding,
  listFindings,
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
    }
    void reload(projectId);
  }, [vault, projectId]);

  if (!projects) return <p aria-busy="true">Loading…</p>;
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

  return (
    <>
      <OnboardingTip />
      <section class="panel" aria-labelledby="findings-title">
        <h2 id="findings-title">Vulnerabilities</h2>
        {!projectId ? (
          <EmptyState title="Start with an audit">
            <p>
              Create an audit to start adding vulnerabilities, start from an Excel workbook
              (vulnerabilities, scenarios, recommendations and audit details), or open an audit file
              saved earlier. Switch audits later from the menu next to PwnPoint, at the top.
            </p>
            <div class="row">
              <NewAudit
                onCreate={async (name) => {
                  const p = await createProject(vault, name);
                  upsertAudit(p);
                  selectAudit(p.id);
                }}
              />
              <ImportExcelButton vault={vault} current={null} label="Start from an Excel file…" />
              <OpenMissionButton
                vault={vault}
                label="Open audit file…"
                onImported={(result, text) => {
                  void refreshAudits(vault, result.projects[0]?.id).then(() =>
                    setAuditMessage(text),
                  );
                }}
              />
            </div>
          </EmptyState>
        ) : (
          <>
            <div class="row toolbar">
              <div class="row">
                <div class="split-button">
                  <button type="button" class="primary" onClick={() => void addFinding('')}>
                    + New vulnerability
                  </button>
                  {categories.length > 0 && (
                    <CategoryMenu
                      categories={categories}
                      onPick={(code) => void addFinding(code)}
                    />
                  )}
                </div>
                <button type="button" class="small" onClick={() => setEditCategories(true)}>
                  Categories…
                </button>
              </div>
              <Filters filter={filter} categories={categories} onChange={setFilter} />
            </div>
            <p role="status" class="muted">
              {message}
            </p>

            {findings.length === 0 ? (
              <EmptyState title="No vulnerabilities in this audit yet">
                <p>
                  Add the first one with <strong>+ New vulnerability</strong>. In a finding, paste
                  screenshots with Ctrl/Cmd+V: their metadata is removed and you can redact them.
                </p>
              </EmptyState>
            ) : (
              <>
                <p class="muted" data-testid="findings-count">
                  {filtered
                    ? `Showing ${shown.length} of ${findings.length} vulnerabilities`
                    : `${findings.length} ${findings.length > 1 ? 'vulnerabilities' : 'vulnerability'}`}
                </p>
                {shown.length === 0 ? (
                  <p>
                    No vulnerability matches these filters.{' '}
                    <button type="button" class="link" onClick={() => setFilter({})}>
                      Clear filters
                    </button>
                  </p>
                ) : (
                  <FindingTable
                    findings={shown}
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
                {project && <ProjectExport vault={vault} project={project} findings={findings} />}
              </>
            )}
          </>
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
    </>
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
  sort: ListSort | null;
  onSort: (key: SortKey) => void;
  onDuplicate: (f: Finding) => void;
  onDelete: (f: Finding) => void;
}) {
  return (
    <table class="findings-table">
      <thead>
        <tr>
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
              <td class="ref">{ref}</td>
              <td>
                <a href={findingHref(f.id)}>{f.title || <em>Untitled vulnerability</em>}</a>
              </td>
              <td>
                <span class={`badge sev-${severity.toLowerCase()}`}>{severityLabel(severity)}</span>
              </td>
              <td class="num">{isCvssRated(f) ? findingCvss(f).score.toFixed(1) : '—'}</td>
              <td>{f.status === 'draft' ? 'Draft' : 'Validated'}</td>
              <td class="actions">
                <button
                  type="button"
                  class="small"
                  aria-label={`Duplicate ${ref}`}
                  onClick={() => props.onDuplicate(f)}
                >
                  Duplicate
                </button>
                <button
                  type="button"
                  class="small danger"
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
  );
}

function NewAudit({ onCreate }: { onCreate: (name: string) => Promise<void> }) {
  const [name, setName] = useState('');
  return (
    <form
      class="row"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) void onCreate(name).then(() => setName(''));
      }}
    >
      <label for="new-project">Audit name</label>
      <input
        id="new-project"
        type="text"
        placeholder="e.g. ACME internal pentest 2026"
        value={name}
        onInput={(e) => setName(e.currentTarget.value)}
      />
      <button type="submit" class="primary" disabled={!name.trim()}>
        Create audit
      </button>
    </form>
  );
}

/** The "▾" next to "+ New finding": a finding numbered in a category. Escape or a click outside closes it. */
function CategoryMenu(props: { categories: Category[]; onPick: (code: string) => void }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      const menu = ref.current;
      if (menu?.open && !menu.contains(e.target as Node)) menu.open = false;
    };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);
  return (
    <details
      class="split-menu"
      ref={ref}
      onKeyDown={(e) => {
        const menu = ref.current;
        if (e.key === 'Escape' && menu?.open) {
          menu.open = false;
          menu.querySelector('summary')?.focus();
        }
      }}
    >
      <summary class="primary" aria-label="New vulnerability in a category">
        ▾
      </summary>
      <ul role="list">
        {props.categories.map((c) => (
          <li key={c.code}>
            <button type="button" onClick={() => props.onPick(c.code)}>
              <span class="ref">VLN.{c.code}</span> {c.name}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
