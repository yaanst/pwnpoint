import { useEffect, useRef, useState } from 'preact/hooks';
import { calculateBaseScore, toVector } from '../cvss/cvss31';
import type { Finding, Project } from '../findings/model';
import { trackSave, whenSaved } from '../findings/pendingSaves';
import { type Recommendation, recommendationRef, sortForPlan } from '../recommendations/model';
import { Errors } from '../storage/PassphraseFields';
import { themeForAudit } from '../slides/theme';
import { loadTheme } from '../slides/themeStore';
import type { Vault } from '../storage/vault';
import { EntryFields } from './EntryFields';
import {
  entryFromFinding,
  entrySeverity,
  entryTexts,
  findClientData,
  type LibraryEntry,
  sameTitle,
  updatedEntry,
} from './model';
import { listEntries, newEntryId, saveEntry } from './repository';

/**
 * Turns a vulnerability into a library entry, after the user reviewed the text. The
 * vulnerability itself is not changed.
 */
export function SaveToLibraryDialog(props: {
  vault: Vault;
  finding: Finding;
  /** The audit's recommendations, or only the linked ones: unlinked ones are ignored. */
  recommendations: Recommendation[];
  /** `message`: what was saved; undefined when cancelled. */
  onClose: (message?: string) => void;
}) {
  const { vault, finding, onClose } = props;
  const linked = sortForPlan(
    props.recommendations.filter((r) => r.findingIds.includes(finding.id)),
  );
  const ref = useRef<HTMLDialogElement>(null);
  const [recId, setRecId] = useState(linked[0]?.id ?? '');
  const [entry, setEntry] = useState<LibraryEntry | null>(null);
  const [project, setProject] = useState<Project>();
  const [library, setLibrary] = useState<LibraryEntry[]>([]);
  const [update, setUpdate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  useEffect(() => {
    ref.current?.showModal();
    void whenSaved().then(async () => {
      const p = await vault.get<Project>('projects', finding.projectId);
      setProject(p);
      setLibrary(await listEntries(vault));
      setEntry(
        entryFromFinding(finding, {
          id: newEntryId(),
          now: Date.now(),
          language: themeForAudit(await loadTheme(vault), p?.mission).language,
          recommendation: linked[0],
        }),
      );
    });
  }, []);

  const chooseRecommendation = (id: string) => {
    setRecId(id);
    const r = linked.find((x) => x.id === id);
    setEntry((e) => {
      if (!e) return e;
      const { recommendation: _old, ...rest } = e;
      return r ? { ...rest, recommendation: { title: r.title, description: r.description } } : rest;
    });
  };

  // The French and English versions of a write-up are two entries.
  const same = entry
    ? library.find((e) => e.language === entry.language && sameTitle(e.title, entry.title))
    : undefined;
  const hints = entry ? findClientData(entryTexts(entry), finding.assets, project) : [];

  const save = async (event: Event) => {
    event.preventDefault();
    if (!entry || busy) return;
    if (!entry.title.trim()) return setErrors(['Add a title.']);
    setBusy(true);
    try {
      const updating = update && same;
      await trackSave(saveEntry(vault, updating ? updatedEntry(same, entry) : entry));
      onClose(`${updating ? 'Library entry updated' : 'Saved to the library'}: “${entry.title}”.`);
    } catch {
      setErrors(['The entry could not be saved.']);
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={ref}
      class="dialog import-dialog"
      aria-labelledby="save-to-library-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <h2 id="save-to-library-title">Save to the library</h2>
      {!entry ? (
        <p aria-busy="true">Loading…</p>
      ) : (
        <form onSubmit={(e) => void save(e)} noValidate>
          <p class="warning">Remove anything that identifies the client before saving.</p>
          <p>
            Assets, screenshots, private notes, retest result, environmental metrics and severity
            override are never copied. Changes made here do not change the vulnerability.
          </p>
          {linked.length > 1 && (
            <div class="field">
              <label for="lib-rec-choice">Recommendation to copy</label>
              <select
                id="lib-rec-choice"
                value={recId}
                onChange={(e) => chooseRecommendation(e.currentTarget.value)}
              >
                <option value="">None</option>
                {linked.map((r) => (
                  <option key={r.id} value={r.id}>
                    {recommendationRef(r)} {r.title}
                  </option>
                ))}
              </select>
            </div>
          )}
          <EntryFields value={entry} onChange={setEntry} />
          <p class="muted">
            {entrySeverity(entry) === 'NotRated' ? (
              'CVSS: not rated.'
            ) : (
              <>
                CVSS 3.1 base score: {calculateBaseScore(entry.cvss).score.toFixed(1)}{' '}
                <code>{toVector(entry.cvss)}</code>
              </>
            )}
          </p>
          {same && (
            <fieldset class="field">
              <legend>The library already has an entry with this title</legend>
              <label class="checkbox">
                <input
                  type="radio"
                  name="library-save-mode"
                  checked={!update}
                  onChange={() => setUpdate(false)}
                />
                Save as a new entry
              </label>
              <label class="checkbox">
                <input
                  type="radio"
                  name="library-save-mode"
                  checked={update}
                  onChange={() => setUpdate(true)}
                />
                Replace the text of the existing entry
              </label>
            </fieldset>
          )}
          <div role="status" data-testid="client-data">
            {hints.length > 0 && (
              <div class="warning">
                <p>This text may identify the client:</p>
                <ul>
                  {hints.map((h) => (
                    <li key={`${h.kind}-${h.text}`}>
                      {h.kind}: <strong>{h.text}</strong>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <p class="hint">
            The check looks for the audit's assets, name, client and product, IP addresses, e-mail
            addresses and internal host names. It can miss some: read the text too.
          </p>
          <Errors id="save-to-library-errors" errors={errors} />
          <div class="dialog-actions">
            <button type="button" disabled={busy} onClick={() => onClose()}>
              Cancel
            </button>
            <button type="submit" class={hints.length ? 'danger' : 'primary'} disabled={busy}>
              {hints.length ? 'Save anyway' : 'Save to the library'}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
