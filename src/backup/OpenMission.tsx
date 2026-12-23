import { useEffect, useRef, useState } from 'preact/hooks';
import { ImageImportError } from '../evidence/image';
import type { Project } from '../findings/model';
import { Errors } from '../storage/PassphraseFields';
import { mergeMessage } from '../library/model';
import type { Vault } from '../storage/vault';
import { emit } from '../ui/events';
import { currentAudit } from '../ui/audits';
import { plural } from '../ui/plural';
import { whenSaved } from '../findings/pendingSaves';
import { canvasReencode } from './files';
import { type MergeOutcome, nothingToMerge, type Side } from './merge';
import { mergedMessage, MergeReview } from './MergeReview';
import {
  MAX_MISSION_BYTES,
  MISSION_EXTENSION,
  type OpenedMission,
  openMissionFile,
} from './mission';
import {
  type ConflictMode,
  existingProjects,
  mergeIntoAudit,
  missionCounts,
  previewMerge,
  type RestoreResult,
  restoreMission,
} from './repository';
import type { MissionContent } from './validate';

interface ButtonProps {
  vault: Vault;
  label: string;
  class?: string;
  onImported: (result: RestoreResult, message: string) => void;
}

/** A button that opens a `.pwnp` file (native file dialog in every browser) and imports it. */
export function OpenMissionButton({ vault, label, class: className, onImported }: ButtonProps) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  return (
    <>
      <button type="button" class={className} onClick={() => input.current?.click()}>
        {label}
      </button>
      <input
        ref={input}
        type="file"
        accept={`${MISSION_EXTENSION},application/octet-stream`}
        hidden
        data-testid="mission-file"
        onChange={(e) => {
          const chosen = e.currentTarget.files?.[0] ?? null;
          e.currentTarget.value = '';
          setFile(chosen);
        }}
      />
      {file && (
        <OpenMissionDialog
          key={`${file.name}-${file.lastModified}`}
          vault={vault}
          file={file}
          onClose={(result, message) => {
            setFile(null);
            if (result && message) onImported(result, message);
          }}
        />
      )}
    </>
  );
}

interface Reviewing {
  name: 'review';
  content: MissionContent;
  existing: Project[];
}

/** What to do with the file: `merge` into the audit of this browser named by `mergeTarget`. */
type Action = ConflictMode | 'merge';

type Step =
  | { name: 'reading' }
  | { name: 'error'; errors: string[] }
  | { name: 'passphrase'; open: (p: string) => Promise<OpenedMission>; errors: string[] }
  | Reviewing
  | { name: 'merge'; review: Reviewing; target: Project; outcome: MergeOutcome }
  | { name: 'importing' };

/**
 * The audit a file can be merged into: its own version in this browser, or the current audit for
 * a file this browser does not know. Full backups are restored, not merged.
 */
function mergeTarget({ content, existing }: Reviewing): Project | null {
  if (content.scope !== 'project' || content.projects.length !== 1) return null;
  return existing[0] ?? currentAudit();
}

export function OpenMissionDialog(props: {
  vault: Vault;
  file: File;
  onClose: (result?: RestoreResult, message?: string) => void;
}) {
  const { vault, file, onClose } = props;
  const ref = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<Step>({ name: 'reading' });
  const [passphrase, setPassphrase] = useState('');
  const [action, setAction] = useState<Action>('copy');
  const [choices, setChoices] = useState<ReadonlyMap<string, Side>>(new Map());
  const [withTheme, setWithTheme] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const handle = async (opened: OpenedMission) => {
    if (opened.status === 'error') setStep({ name: 'error', errors: opened.errors });
    else if (opened.status === 'needs-passphrase') {
      setStep({ name: 'passphrase', open: opened.open, errors: [] });
    } else {
      const review: Reviewing = {
        name: 'review',
        content: opened.content,
        existing: await existingProjects(vault, opened.content),
      };
      // Two versions of one audit: merging is the choice that loses nothing.
      if (review.existing.length && mergeTarget(review)) setAction('merge');
      setStep(review);
    }
  };

  useEffect(() => {
    ref.current?.showModal();
    if (file.size > MAX_MISSION_BYTES) {
      setStep({ name: 'error', errors: ['This file is larger than 1 GB.'] });
      return;
    }
    void file
      .arrayBuffer()
      .then((buffer) => handle(openMissionFile(new Uint8Array(buffer))))
      .catch(() => setStep({ name: 'error', errors: ['This file could not be read.'] }));
  }, []);

  const unlock = async (event: Event) => {
    event.preventDefault();
    if (step.name !== 'passphrase') return;
    const open = step.open;
    setStep({ name: 'reading' });
    const opened = await open(passphrase);
    if (opened.status === 'error' && /Wrong passphrase/.test(opened.errors[0] ?? '')) {
      setStep({ name: 'passphrase', open, errors: opened.errors });
    } else await handle(opened);
  };

  const showMerge = async (review: Reviewing, picked: ReadonlyMap<string, Side>) => {
    const target = mergeTarget(review);
    const [file] = review.content.projects;
    if (!target || !file) return;
    try {
      // What is being typed in the page behind counts too.
      emit('flush-saves');
      await whenSaved();
      const { outcome } = await previewMerge(vault, target.id, file, picked);
      setChoices(picked);
      setStep({ name: 'merge', review, target, outcome });
    } catch (e) {
      setStep({
        name: 'error',
        errors: [e instanceof Error ? e.message : 'The two versions could not be compared.'],
      });
    }
  };

  const mergeNow = async () => {
    if (step.name !== 'merge') return;
    const { target, review, outcome } = step;
    const [file] = review.content.projects;
    if (!file) return;
    if (nothingToMerge(outcome) && !outcome.differences.length) return onClose();
    setStep({ name: 'importing' });
    try {
      const done = await mergeIntoAudit(vault, target.id, file, {
        choices,
        reencode: canvasReencode,
      });
      onClose(
        { projects: [done.content.project], replaced: 0, copied: 0, themeRestored: false },
        mergedMessage(target.name, done),
      );
    } catch (e) {
      setStep({
        name: 'error',
        errors: [
          e instanceof ImageImportError
            ? `An image in the file could not be processed: ${e.message} Nothing was merged.`
            : 'The merge did not finish. Check the audit, then try again.',
        ],
      });
    }
  };

  const importNow = async () => {
    if (step.name !== 'review') return;
    if (action === 'merge') return showMerge(step, new Map());
    const { content } = step;
    setStep({ name: 'importing' });
    try {
      const result = await restoreMission(vault, content, {
        conflict: action,
        theme: withTheme,
        reencode: canvasReencode,
      });
      const c = missionCounts(content);
      onClose(
        result,
        `Imported ${plural(c.projects, 'audit')} (${plural(c.findings, 'vulnerability', 'vulnerabilities')}, ` +
          `${plural(c.images, 'image')}, ${plural(c.scenarios, 'scenario')}` +
          (c.recommendations ? `, ${plural(c.recommendations, 'recommendation')})` : ')') +
          (result.themeRestored ? ' and the report template.' : '.') +
          (result.library ? ` ${mergeMessage(result.library)}` : ''),
      );
    } catch (e) {
      setErrors([
        e instanceof ImageImportError
          ? `An image in the file could not be processed: ${e.message} Nothing was imported.`
          : 'The import failed. Nothing was imported.',
      ]);
      setStep({ name: 'error', errors: [] });
    }
  };

  const busy = step.name === 'reading' || step.name === 'importing';

  return (
    <dialog
      ref={ref}
      class="dialog"
      aria-labelledby="open-mission-title"
      aria-busy={busy}
      onCancel={(e) => {
        e.preventDefault();
        if (step.name !== 'importing') onClose();
      }}
    >
      <h2 id="open-mission-title">Open {file.name}</h2>

      {step.name === 'reading' && <p role="status">Reading the file…</p>}
      {step.name === 'importing' && <p role="status">Importing…</p>}

      {step.name === 'error' && (
        <>
          <p>This file cannot be imported:</p>
          <Errors id="open-mission-errors" errors={[...step.errors, ...errors]} />
          <div class="dialog-actions">
            <button type="button" onClick={() => onClose()}>
              Close
            </button>
          </div>
        </>
      )}

      {step.name === 'passphrase' && (
        <form class="stack" onSubmit={(e) => void unlock(e)} noValidate>
          <p>This file is encrypted. Enter the passphrase it was saved with.</p>
          <label for="open-mission-passphrase">File passphrase</label>
          <input
            id="open-mission-passphrase"
            type="password"
            autocomplete="off"
            autofocus
            value={passphrase}
            onInput={(e) => setPassphrase(e.currentTarget.value)}
          />
          <Errors id="open-mission-errors" errors={step.errors} />
          <div class="dialog-actions">
            <button type="button" onClick={() => onClose()}>
              Cancel
            </button>
            <button type="submit" class="primary" disabled={!passphrase}>
              Unlock
            </button>
          </div>
        </form>
      )}

      {step.name === 'review' && (
        <Review
          content={step.content}
          existing={step.existing}
          target={mergeTarget(step)}
          action={action}
          onAction={setAction}
          withTheme={withTheme}
          onTheme={setWithTheme}
          onCancel={() => onClose()}
          onImport={() => void importNow()}
        />
      )}

      {step.name === 'merge' && (
        <MergeReview
          auditName={step.target.name}
          outcome={step.outcome}
          onChoose={(ids, use) => {
            const next = new Map(choices);
            for (const id of ids) next.set(id, use);
            void showMerge(step.review, next);
          }}
          onBack={() => setStep(step.review)}
          onMerge={() => void mergeNow()}
        />
      )}
    </dialog>
  );
}

function Review(p: {
  content: MissionContent;
  existing: Project[];
  target: Project | null;
  action: Action;
  onAction: (a: Action) => void;
  withTheme: boolean;
  onTheme: (v: boolean) => void;
  onCancel: () => void;
  onImport: () => void;
}) {
  const { content, existing, target } = p;
  const merging = p.action === 'merge';
  const option = (action: Action, label: string) => (
    <label class="checkbox">
      <input
        type="radio"
        name="conflict"
        checked={p.action === action}
        onChange={() => p.onAction(action)}
      />
      {label}
    </label>
  );
  const saved = content.exportedAt ? new Date(content.exportedAt).toLocaleString() : 'unknown';
  return (
    <div class="stack">
      <p>
        {content.scope === 'all' ? 'Full backup' : 'Audit file'} saved {saved}
        {content.appVersion && ` with PwnPoint v${content.appVersion}`}. It contains:
      </p>
      <ul data-testid="mission-contents">
        {content.projects.map(({ project, findings, evidence, scenarios }) => (
          <li key={project.id}>
            <strong>{project.name}</strong>:{' '}
            {plural(findings.length, 'vulnerability', 'vulnerabilities')},{' '}
            {plural(evidence.length, 'image')}, {plural(scenarios.length, 'scenario')}
          </li>
        ))}
        {content.theme && <li>The report template “{content.theme.name}”</li>}
        {content.library && (
          <li>
            The library: {plural(content.library.length, 'entry', 'entries')}, added to this
            browser's library (the most recent version of each entry is kept)
          </li>
        )}
      </ul>

      {existing.length > 0 && (
        <fieldset>
          <legend>
            Already in this browser: {existing.map((e) => e.name).join(', ')}. What should happen?
          </legend>
          {target && option('merge', 'Merge the two versions (you check the changes first)')}
          {option('copy', 'Keep both (import as a copy)')}
          {option('replace', "Replace with the file's version")}
          {p.action === 'replace' && (
            <p class="warning">
              ⚠️ Changes made in this browser since the file was saved will be lost.
            </p>
          )}
        </fieldset>
      )}
      {existing.length === 0 && target && (
        <fieldset>
          <legend>Where should it go?</legend>
          {option('copy', 'Open it as an audit of its own')}
          {option('merge', `Add its content to “${target.name}”`)}
        </fieldset>
      )}

      {content.theme && !merging && (
        <label class="checkbox">
          <input
            type="checkbox"
            checked={p.withTheme}
            onChange={(e) => p.onTheme(e.currentTarget.checked)}
          />
          Also use the file's report template (replaces the current one)
        </label>
      )}

      <p class="muted">Every screenshot is re-encoded on import; nothing in the file is run.</p>
      <div class="dialog-actions">
        <button type="button" onClick={p.onCancel}>
          Cancel
        </button>
        <button type="button" class="primary" onClick={p.onImport}>
          {merging ? 'Next: check the changes' : 'Import'}
        </button>
      </div>
    </div>
  );
}
