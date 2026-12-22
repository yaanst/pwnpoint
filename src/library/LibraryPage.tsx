import { useEffect, useRef, useState } from 'preact/hooks';
import { today } from '../backup/files';
import { downloadBlob } from '../export/collect';
import { whenSaved } from '../findings/pendingSaves';
import { Errors } from '../storage/PassphraseFields';
import type { Vault } from '../storage/vault';
import { EmptyState } from '../ui/EmptyState';
import { PageHeader } from '../ui/PageHeader';
import { libraryEntryHref } from '../ui/router';
import { DeleteEntryDialog } from './DeleteEntryDialog';
import { exportLibrary, MAX_LIBRARY_BYTES, parseLibraryFile } from './file';
import {
  LANGUAGE_NAMES,
  type LibraryEntry,
  mergeMessage,
  searchEntries,
  sortEntries,
} from './model';
import { createEntry, deleteEntry, listEntries, mergeEntries } from './repository';
import { SeverityBadge } from './SeverityBadge';
import { starterEntries } from './starter';

/** Every write-up of the library, with search, import and export. Not tied to an audit. */
export function LibraryPage({ vault }: { vault: Vault }) {
  const [entries, setEntries] = useState<LibraryEntry[] | null>(null);
  const [search, setSearch] = useState('');
  const [toDelete, setToDelete] = useState<LibraryEntry | null>(null);
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const file = useRef<HTMLInputElement>(null);

  const reload = async () => setEntries(sortEntries(await listEntries(vault)));
  useEffect(() => {
    void whenSaved().then(reload);
  }, [vault]);

  if (!entries) return <p aria-busy="true">Loading…</p>;
  const shown = searchEntries(entries, search);

  const report = (text: string, problems: string[] = []) => {
    setMessage(text);
    setErrors(problems);
  };
  const merge = async (list: LibraryEntry[]) => {
    const result = await mergeEntries(vault, list);
    await reload();
    report(mergeMessage(result));
  };
  const importFile = async (chosen: File) => {
    if (chosen.size > MAX_LIBRARY_BYTES) return report('', ['This file is larger than 20 MB.']);
    try {
      const result = parseLibraryFile(await chosen.text());
      if (result.ok) await merge(result.entries);
      else report('', result.errors);
    } catch {
      report('', ['This file could not be imported.']);
    }
  };
  const exportAll = () => {
    const name = `pwnpoint-library-${today()}.json`;
    downloadBlob(new Blob([exportLibrary(entries)], { type: 'application/json' }), name);
    report(`Library exported to ${name}. This file is not encrypted.`);
  };

  return (
    <section aria-labelledby="library-title">
      <PageHeader
        id="library-title"
        title="Library"
        summary="Write-ups you can reuse in any audit. An entry never holds assets, screenshots or notes."
        actions={
          <>
            <button type="button" onClick={() => file.current?.click()}>
              Import…
            </button>
            <button type="button" disabled={entries.length === 0} onClick={exportAll}>
              Export…
            </button>
            <button
              type="button"
              class="primary"
              onClick={() =>
                void createEntry(vault).then((e) => {
                  location.hash = libraryEntryHref(e.id);
                })
              }
            >
              + New entry
            </button>
          </>
        }
      />
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        hidden
        data-testid="library-file"
        onChange={(e) => {
          const chosen = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (chosen) void importFile(chosen);
        }}
      />
      <p role="status" class="muted">
        {message}
      </p>
      <Errors id="library-errors" errors={errors} />
      {entries.length === 0 ? (
        <EmptyState title="The library is empty">
          <p>
            Write an entry with <strong>+ New entry</strong>, import a colleague's library, or start
            from 12 common write-ups in English, with a CVSS score and a recommendation.
          </p>
          <button type="button" onClick={() => void merge(starterEntries())}>
            Add starter entries
          </button>
        </EmptyState>
      ) : (
        <>
          <div class="row toolbar filters">
            <label for="library-search">Search</label>
            <input
              id="library-search"
              type="search"
              placeholder="Title, text, category"
              value={search}
              onInput={(e) => setSearch(e.currentTarget.value)}
            />
            <span class="muted" role="status">
              {shown.length} of {entries.length}
            </span>
          </div>
          {shown.length === 0 ? (
            <p>No entry matches this search.</p>
          ) : (
            <div class="table-wrap">
              <table class="findings-table">
                <thead>
                  <tr>
                    <th scope="col">Title</th>
                    <th scope="col">Severity</th>
                    <th scope="col">Category</th>
                    <th scope="col">Language</th>
                    <th scope="col">
                      <span class="visually-hidden">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((e) => (
                    <tr key={e.id}>
                      <td>
                        <a href={libraryEntryHref(e.id)}>{e.title || <em>Untitled entry</em>}</a>
                      </td>
                      <td>
                        <SeverityBadge entry={e} />
                      </td>
                      <td>{e.category ?? '—'}</td>
                      <td>{LANGUAGE_NAMES[e.language]}</td>
                      <td class="actions">
                        <button
                          type="button"
                          class="small quiet danger"
                          aria-label={`Delete ${e.title || 'untitled entry'}`}
                          onClick={() => setToDelete(e)}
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
        </>
      )}
      {toDelete && (
        <DeleteEntryDialog
          entry={toDelete}
          onCancel={() => setToDelete(null)}
          onConfirm={() =>
            void deleteEntry(vault, toDelete.id)
              .then(reload)
              .then(() => {
                setToDelete(null);
                report(`“${toDelete.title || 'Untitled entry'}” deleted.`);
              })
          }
        />
      )}
    </section>
  );
}
