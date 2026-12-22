import { useEffect, useRef, useState } from 'preact/hooks';
import type { Project } from '../findings/model';
import { trackSave, whenSaved } from '../findings/pendingSaves';
import { Errors } from '../storage/PassphraseFields';
import type { Vault } from '../storage/vault';
import { refreshAudits } from '../ui/audits';
import { emit } from '../ui/events';
import { LIBRARY_HREF } from '../ui/router';
import { LANGUAGE_NAMES, type LibraryEntry, searchEntries, sortEntries } from './model';
import { createFromLibrary, listEntries } from './repository';
import { SeverityBadge } from './SeverityBadge';

/** Picks library entries and creates a draft vulnerability from each one in `project`. */
export function LibraryPicker(props: {
  vault: Vault;
  project: Project;
  /** The ids of the created vulnerabilities, in the order shown; empty when cancelled. */
  onClose: (createdIds: string[]) => void;
}) {
  const { vault, project, onClose } = props;
  const ref = useRef<HTMLDialogElement>(null);
  const [entries, setEntries] = useState<LibraryEntry[] | null>(null);
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [withRecommendations, setWithRecommendations] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  useEffect(() => {
    ref.current?.showModal();
    void whenSaved().then(async () => setEntries(sortEntries(await listEntries(vault))));
  }, [vault]);

  const shown = searchEntries(entries ?? [], search);
  const chosen = (entries ?? []).filter((e) => picked.has(e.id));

  const toggle = (id: string, on: boolean) => {
    const next = new Set(picked);
    if (on) next.add(id);
    else next.delete(id);
    setPicked(next);
  };

  const create = async (event: Event) => {
    event.preventDefault();
    if (!chosen.length || busy) return;
    setBusy(true);
    setErrors([]);
    try {
      const ids = await trackSave(
        createFromLibrary(vault, project.id, chosen, { withRecommendations }),
      );
      emit('recommendations-changed');
      await refreshAudits(vault); // the audit's counters moved
      onClose(ids);
    } catch (e) {
      setErrors([e instanceof Error ? e.message : 'The vulnerabilities could not be created.']);
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={ref}
      class="dialog import-dialog"
      aria-labelledby="library-picker-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose([]);
      }}
    >
      <h2 id="library-picker-title">New vulnerability from the library</h2>
      {!entries ? (
        <p aria-busy="true">Loading…</p>
      ) : entries.length === 0 ? (
        <>
          <p>
            The library is empty.{' '}
            <a href={LIBRARY_HREF} onClick={() => onClose([])}>
              Open the library
            </a>{' '}
            to write entries, import some or add the starter entries.
          </p>
          <div class="dialog-actions">
            <button type="button" onClick={() => onClose([])}>
              Close
            </button>
          </div>
        </>
      ) : (
        <form onSubmit={(e) => void create(e)} noValidate>
          <p>
            Each entry you pick becomes a draft in <strong>{project.name}</strong>. Check its CVSS
            score, then add the assets and evidence.
          </p>
          <div class="row toolbar filters">
            <label for="library-picker-search">Search</label>
            <input
              id="library-picker-search"
              type="search"
              placeholder="Title, text, category"
              autofocus
              value={search}
              onInput={(e) => setSearch(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.preventDefault(); // searching must not create anything
              }}
            />
          </div>
          {shown.length === 0 ? (
            <p role="status">No entry matches this search.</p>
          ) : (
            <div class="table-scroll">
              <table class="import-table">
                <thead>
                  <tr>
                    <th scope="col">Title</th>
                    <th scope="col">Severity</th>
                    <th scope="col">Category</th>
                    <th scope="col">Language</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((e) => (
                    <tr key={e.id}>
                      <td>
                        <label class="checkbox">
                          <input
                            type="checkbox"
                            checked={picked.has(e.id)}
                            onChange={(ev) => toggle(e.id, ev.currentTarget.checked)}
                          />
                          {e.title || 'Untitled entry'}
                        </label>
                      </td>
                      <td>
                        <SeverityBadge entry={e} />
                      </td>
                      <td>{e.category ?? '—'}</td>
                      <td>{LANGUAGE_NAMES[e.language]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <label class="checkbox">
            <input
              type="checkbox"
              checked={withRecommendations}
              onChange={(e) => setWithRecommendations(e.currentTarget.checked)}
            />
            Add its recommendation too
          </label>
          <p class="hint">
            If the audit already has a recommendation with the same title, it is linked instead of
            creating another one.
          </p>
          <Errors id="library-picker-errors" errors={errors} />
          <div class="dialog-actions">
            <button type="button" disabled={busy} onClick={() => onClose([])}>
              Cancel
            </button>
            <button type="submit" class="primary" disabled={!chosen.length || busy}>
              {chosen.length > 1
                ? `Create ${chosen.length} vulnerabilities`
                : 'Create vulnerability'}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
