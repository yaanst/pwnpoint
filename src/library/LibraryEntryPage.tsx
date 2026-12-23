import { useEffect, useState } from 'preact/hooks';
import { CvssCalculator } from '../cvss/CvssCalculator';
import { DEFAULT_CVSS } from '../findings/model';
import { whenSaved } from '../findings/pendingSaves';
import { useAutosave } from '../findings/useAutosave';
import type { Vault } from '../storage/vault';
import { FormSection } from '../ui/FormSection';
import { PageHeader } from '../ui/PageHeader';
import { LIBRARY_HREF } from '../ui/router';
import { SAVE_TEXT } from '../ui/saveText';
import { DeleteEntryDialog } from './DeleteEntryDialog';
import { EntryFields } from './EntryFields';
import { entrySeverity, type LibraryEntry } from './model';
import { deleteEntry, getEntry, saveEntry } from './repository';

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
    <article aria-labelledby="library-entry-heading">
      <PageHeader
        id="library-entry-heading"
        title={entry.title || 'Untitled entry'}
        back={{ href: LIBRARY_HREF, label: 'Library' }}
        summary="Keep this text generic: it is reused for other clients. Changing it does not change vulnerabilities already created from it."
        meta={
          <span class="muted" role="status" data-testid="save-status">
            {SAVE_TEXT[autosave.status]}
          </span>
        }
        actions={
          <button type="button" class="quiet danger" onClick={() => setAskDelete(true)}>
            Delete entry
          </button>
        }
      />
      <FormSection title="Write-up">
        <EntryFields value={entry} onChange={setEntry} />
      </FormSection>
      <FormSection title="Severity">
        <CvssCalculator
          value={entry.cvss}
          rated={entrySeverity(entry) !== 'NotRated'}
          onChange={(cvss) => setEntry((e) => ({ ...e, cvss, cvssRated: true }))}
          onClear={() => setEntry((e) => ({ ...e, cvss: { ...DEFAULT_CVSS }, cvssRated: false }))}
        />
      </FormSection>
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
