import { useEffect, useRef, useState } from 'preact/hooks';
import { OpenMissionDialog } from '../backup/OpenMission';
import { ConfirmDialog } from './ConfirmDialog';
import { emit } from './events';
import { whenSaved } from '../findings/pendingSaves';
import { MISSION_EXTENSION } from '../backup/mission';
import { SaveMissionDialog } from '../backup/SaveMissionDialog';
import { createProject, renameProject } from '../findings/repository';
import { afterImport, ImportDialog, XLSX_ACCEPT } from '../import/ImportDialog';
import type { Vault } from '../storage/vault';
import { refreshAudits, selectAudit, setAuditMessage, upsertAudit, useAudits } from './audits';
import { AUDIT_HREF, type Page } from './router';

/** List page of each editor: switching audit while editing goes back to that list. */
const LIST_OF: Partial<Record<Page['name'], string>> = {
  finding: '#/vulnerabilities',
  scenario: '#/scenarios',
  recommendation: '#/recommendations',
};

type Dialog = 'save' | 'rename' | 'delete' | 'new' | null;

/** At the top of the sidebar: the current audit and a menu for everything about audits. */
export function AuditSwitcher({ vault, page }: { vault: Vault; page: Page['name'] }) {
  const { projects, project } = useAudits(vault);
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [file, setFile] = useState<File | null>(null);
  const [excel, setExcel] = useState<File | null>(null);
  const excelInput = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  if (!projects) return null;
  const act = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  const name = project?.name ?? 'No audit';

  return (
    <div class="audit-switcher" ref={root}>
      <button
        ref={button}
        type="button"
        class="audit-button"
        aria-expanded={open}
        aria-controls="audit-menu"
        aria-label={`Audit: ${name}`}
        title={name}
        onClick={() => setOpen(!open)}
      >
        <span class="audit-name">{name}</span> <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div id="audit-menu" class="audit-menu" role="group" aria-label="Audits">
          {projects.length > 0 && (
            <>
              <h3 id="audit-switch">Switch audit</h3>
              <ul aria-labelledby="audit-switch">
                {projects.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      class="item"
                      aria-current={p.id === project?.id ? 'true' : undefined}
                      onClick={act(() => {
                        if (p.id === project?.id) return;
                        selectAudit(p.id);
                        const list = LIST_OF[page];
                        if (list) location.hash = list;
                      })}
                    >
                      <span class="check" aria-hidden="true">
                        {p.id === project?.id ? '✓' : ''}
                      </span>
                      {p.name}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {project && (
            <>
              <h3>This audit</h3>
              <button type="button" class="item" onClick={act(() => setDialog('save'))}>
                Save audit file…
              </button>
              <button type="button" class="item" onClick={act(() => setDialog('rename'))}>
                Rename…
              </button>
              <button type="button" class="item danger" onClick={act(() => setDialog('delete'))}>
                Delete…
              </button>
              <hr />
            </>
          )}
          <button type="button" class="item" onClick={act(() => setDialog('new'))}>
            + New audit…
          </button>
          <button type="button" class="item" onClick={act(() => input.current?.click())}>
            Open audit file…
          </button>
          <button type="button" class="item" onClick={act(() => excelInput.current?.click())}>
            Import from Excel…
          </button>
        </div>
      )}
      <input
        ref={input}
        type="file"
        accept={`${MISSION_EXTENSION},application/octet-stream`}
        hidden
        data-testid="audit-file"
        onChange={(e) => {
          const chosen = e.currentTarget.files?.[0] ?? null;
          e.currentTarget.value = '';
          setFile(chosen);
        }}
      />
      <input
        ref={excelInput}
        type="file"
        accept={XLSX_ACCEPT}
        hidden
        data-testid="audit-excel-file"
        onChange={(e) => {
          const chosen = e.currentTarget.files?.[0] ?? null;
          e.currentTarget.value = '';
          setExcel(chosen);
        }}
      />
      {excel && (
        <ImportDialog
          key={`${excel.name}-${excel.lastModified}`}
          vault={vault}
          file={excel}
          current={project}
          onClose={(result) => {
            setExcel(null);
            if (result) void afterImport(vault, result);
          }}
        />
      )}
      {file && (
        <OpenMissionDialog
          key={`${file.name}-${file.lastModified}`}
          vault={vault}
          file={file}
          onClose={(result, message) => {
            setFile(null);
            if (!result) return;
            void refreshAudits(vault, result.projects[0]?.id).then(() => {
              emit('audit-imported');
              if (message) setAuditMessage(message);
            });
          }}
        />
      )}
      {dialog === 'save' && project && (
        <SaveMissionDialog
          vault={vault}
          project={project}
          onClose={(text) => {
            setDialog(null);
            if (text) setAuditMessage(text);
          }}
        />
      )}
      {dialog === 'rename' && project && (
        <NameDialog
          title="Rename audit"
          action="Rename"
          initial={project.name}
          onCancel={() => setDialog(null)}
          onSubmit={async (value) => {
            upsertAudit(await renameProject(vault, project, value));
            setDialog(null);
          }}
        />
      )}
      {dialog === 'delete' && project && (
        <ConfirmDialog
          title={`Delete ${project.name}?`}
          confirmLabel="Delete audit"
          danger
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            setDialog(null);
            emit('flush-saves');
            void whenSaved()
              .then(() => vault.deleteAudit(project.id))
              .then(() => {
                location.hash = AUDIT_HREF;
                return refreshAudits(vault);
              })
              .then(() => setAuditMessage(`Audit deleted: ${project.name}.`));
          }}
        >
          <p>
            Its vulnerabilities, screenshots, scenarios and recommendations are removed from this
            browser. This cannot be undone.
          </p>
          <p>
            Files you saved are not touched. If you may need this audit again, cancel and save an
            audit file first.
          </p>
        </ConfirmDialog>
      )}
      {dialog === 'new' && (
        <NameDialog
          title="New audit"
          action="Create audit"
          initial=""
          onCancel={() => setDialog(null)}
          onSubmit={async (value) => {
            const p = await createProject(vault, value);
            upsertAudit(p);
            selectAudit(p.id);
            setDialog(null);
            location.hash = AUDIT_HREF;
          }}
        />
      )}
    </div>
  );
}

/** Asks for an audit name. */
export function NameDialog(props: {
  title: string;
  action: string;
  initial: string;
  onSubmit: (name: string) => Promise<void>;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(props.initial);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog
      ref={ref}
      class="dialog"
      aria-labelledby="name-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        props.onCancel();
      }}
    >
      <h2 id="name-dialog-title">{props.title}</h2>
      <form
        class="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) void props.onSubmit(name);
        }}
      >
        <label for="audit-name">Audit name</label>
        <input
          id="audit-name"
          type="text"
          class="wide"
          placeholder="e.g. ACME internal pentest 2026"
          value={name}
          autofocus
          onInput={(e) => setName(e.currentTarget.value)}
        />
        <div class="dialog-actions">
          <button type="button" onClick={props.onCancel}>
            Cancel
          </button>
          <button type="submit" class="primary" disabled={!name.trim()}>
            {props.action}
          </button>
        </div>
      </form>
    </dialog>
  );
}
