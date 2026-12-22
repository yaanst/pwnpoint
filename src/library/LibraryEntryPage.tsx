import { useEffect, useState } from 'preact/hooks';
import { CvssCalculator } from '../cvss/CvssCalculator';
import { DEFAULT_CVSS } from '../findings/model';
import { whenSaved } from '../findings/pendingSaves';
import { type SaveStatus, useAutosave } from '../findings/useAutosave';
import type { Vault } from '../storage/vault';
import { LIBRARY_HREF } from '../ui/router';
import { DeleteEntryDialog } from './DeleteEntryDialog';
import { EntryFields } from './EntryFields';
import { entrySeverity, type LibraryEntry } from './model';
import { deleteEntry, getEntry, saveEntry } from './repository';

const SAVE_TEXT: Record<SaveStatus, string> = {
  saved: 'All changes saved',
  unsaved: 'Unsaved changes…',
  saving: 'Saving…',
  error: 'Could not save. Your changes are still on screen; try again.',
};

/** Loads a library entry, then shows its editor. */
export function LibraryEntryPage({ vault, id }: { vault: Vault; id: string }) {
  const [entry, setEntry] = useState<LibraryEntry | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setEntry(undefined);
    void whenSaved()
      .then(() => getEntry(vault, id))
      .then((e) => live && setEntry(e ?? null));
    return () => {
      live = false;
    };
  }, [vault, id]);

  if (entry === undefined) return <p aria-busy="true">Loading…</p>;
  if (entry === null) {
    return (
      <div class="panel" role="alert">
        <h2>Library entry not found</h2>
        <p>
          It may have been deleted. <a href={LIBRARY_HREF}>Back to the library</a>
        </p>
      </div>
    );
  }
  return <EntryEditor key={entry.id} vault={vault} initial={entry} />;
}

function EntryEditor({ vault, initial }: { vault: Vault; initial: LibraryEntry }) {
  const [entry, setEntry] = useState(initial);
  const [askDelete, setAskDelete] = useState(false);
  const autosave = useAutosave(entry, (value) => saveEntry(vault, value));

  return (
    <article class="panel editor" aria-labelledby="library-entry-heading">
      <header class="editor-head">
        <p class="row spread">
          <a href={LIBRARY_HREF}>← Library</a>
          <button type="button" class="small danger" onClick={() => setAskDelete(true)}>
            Delete entry
          </button>
        </p>
        <h2 id="library-entry-heading">{entry.title || 'Untitled entry'}</h2>
        <p class="muted" role="status" data-testid="save-status">
          {SAVE_TEXT[autosave.status]}
        </p>
      </header>
      <p class="hint">
        Keep this text generic: it is reused for other clients. Changing it does not change
        vulnerabilities already created from it.
      </p>
      <EntryFields value={entry} onChange={setEntry} />
      <CvssCalculator
        value={entry.cvss}
        rated={entrySeverity(entry) !== 'NotRated'}
        onChange={(cvss) => setEntry((e) => ({ ...e, cvss, cvssRated: true }))}
        onClear={() => setEntry((e) => ({ ...e, cvss: { ...DEFAULT_CVSS }, cvssRated: false }))}
      />
      {askDelete && (
        <DeleteEntryDialog
          entry={entry}
          onCancel={() => setAskDelete(false)}
          onConfirm={() => {
            autosave.cancel();
            // A save already on its way would bring the entry back: wait for it first.
            void whenSaved()
              .then(() => deleteEntry(vault, entry.id))
              .then(() => {
                location.hash = LIBRARY_HREF;
              });
          }}
        />
      )}
    </article>
  );
}
