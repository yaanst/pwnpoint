import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { allCategories } from '../findings/categories';
import type { Project } from '../findings/model';
import { Errors } from '../storage/PassphraseFields';
import type { Vault } from '../storage/vault';
import { refreshAudits, setAuditMessage } from '../ui/audits';
import { emit } from '../ui/events';
import { buildPlan, type ImportPlan } from './build';
import {
  columnValues,
  FIELDS,
  type ImportMapping,
  mappingFor,
  ROLE_NAMES,
  type SheetMapping,
  type SheetRole,
  suggestColumns,
  suggestMapping,
} from './mapping';
import { type ImportResult, isEmptyAudit, writePlan } from './repository';
import { cellText, columnLetters, readXlsx, type Sheet, type Workbook, XlsxError } from './xlsx';

/** Accepted by the file pickers that open this dialog. */
export const XLSX_ACCEPT =
  '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

type Step = 'reading' | 'error' | 'sheets' | 'columns' | 'review' | 'importing';
const STEPS: [Step, string][] = [
  ['sheets', 'Sheets'],
  ['columns', 'Columns'],
  ['review', 'Review'],
];
const ROLES = Object.keys(ROLE_NAMES) as SheetRole[];
const TABLE_ROLES: SheetRole[] = ['findings', 'scenarios', 'recommendations', 'links'];

interface Props {
  vault: Vault;
  file: File;
  /** The current audit, offered as a target when it is empty. */
  current: Project | null;
  onClose: (result?: ImportResult) => void;
}

const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

/** Import findings, scenarios, recommendations and report details from an Excel workbook. */
export function ImportDialog({ vault, file, current, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<Step>('reading');
  const [errors, setErrors] = useState<string[]>([]);
  const [workbook, setWorkbook] = useState<Workbook | null>(null);
  const [mapping, setMapping] = useState<ImportMapping | null>(null);
  const [currentEmpty, setCurrentEmpty] = useState(false);
  const [target, setTarget] = useState<'new' | 'existing'>('new');
  const [name, setName] = useState(file.name.replace(/\.xlsx$/i, ''));
  const [tab, setTab] = useState('');

  useEffect(() => {
    ref.current?.showModal();
    void (async () => {
      if (current && (await isEmptyAudit(vault, current.id))) {
        setCurrentEmpty(true);
        setTarget('existing');
      }
      try {
        const wb = await readXlsx(new Uint8Array(await file.arrayBuffer()));
        const m = suggestMapping(wb);
        setWorkbook(wb);
        setMapping(m);
        setTab(m.sheets.find((s) => TABLE_ROLES.includes(s.role))?.sheet ?? '');
        setStep('sheets');
      } catch (e) {
        setErrors([e instanceof XlsxError ? e.message : 'This file could not be read.']);
        setStep('error');
      }
    })();
  }, []);

  const plan: ImportPlan | null = useMemo(() => {
    if (!workbook || !mapping || step !== 'review') return null;
    const into = target === 'existing' ? current : null;
    return buildPlan(workbook, mapping, {
      finding: allCategories(into?.categories).map((c) => c.code),
      recommendation: allCategories(into?.recommendationCategories, 'recommendation').map(
        (c) => c.code,
      ),
    });
  }, [workbook, mapping, step, target]);

  const setSheet = (next: SheetMapping) =>
    setMapping(
      (m) => m && { ...m, sheets: m.sheets.map((s) => (s.sheet === next.sheet ? next : s)) },
    );
  const sheetOf = (name: string) => workbook?.sheets.find((s) => s.name === name);

  const importNow = async () => {
    if (!plan) return;
    setStep('importing');
    try {
      const result = await writePlan(
        vault,
        plan,
        target === 'existing' && current
          ? { kind: 'existing', projectId: current.id }
          : { kind: 'new', name: name.trim() || 'Imported audit' },
      );
      onClose(result);
    } catch (e) {
      setErrors([e instanceof Error ? e.message : 'The import failed.']);
      setStep('review');
    }
  };

  const tables = mapping?.sheets.filter((s) => TABLE_ROLES.includes(s.role)) ?? [];
  const active = tables.find((s) => s.sheet === tab) ?? tables[0];

  return (
    <dialog
      ref={ref}
      class="dialog import-dialog"
      aria-labelledby="import-title"
      onCancel={(e) => {
        e.preventDefault();
        if (step !== 'importing') onClose();
      }}
    >
      <h2 id="import-title">Import from Excel</h2>
      {STEPS.some(([s]) => s === step) && (
        <ol class="import-steps" aria-label="Steps">
          {STEPS.map(([s, label], i) => (
            <li key={s} aria-current={s === step ? 'step' : undefined}>
              {i + 1}. {label}
            </li>
          ))}
        </ol>
      )}

      {step === 'reading' && <p aria-busy="true">Reading {file.name}…</p>}

      {step === 'error' && (
        <>
          <Errors id="import-errors" errors={errors} />
          <div class="dialog-actions">
            <button type="button" onClick={() => onClose()}>
              Close
            </button>
          </div>
        </>
      )}

      {step === 'sheets' && workbook && mapping && (
        <>
          <p>
            <strong>{file.name}</strong>: {plural(workbook.sheets.length, 'sheet')}. PwnPoint
            guessed what each sheet holds; change what is wrong.
          </p>
          <fieldset class="import-target">
            <legend>Import into</legend>
            <label class="checkbox">
              <input
                type="radio"
                name="import-target"
                checked={target === 'new'}
                onChange={() => setTarget('new')}
              />
              A new audit named
            </label>
            <label for="import-name" class="visually-hidden">
              New audit name
            </label>
            <input
              id="import-name"
              type="text"
              value={name}
              disabled={target !== 'new'}
              onInput={(e) => setName(e.currentTarget.value)}
            />
            {current && (
              <label class="checkbox">
                <input
                  type="radio"
                  name="import-target"
                  checked={target === 'existing'}
                  disabled={!currentEmpty}
                  onChange={() => setTarget('existing')}
                />
                The current audit, {current.name}
                {!currentEmpty && ' (it already has content)'}
              </label>
            )}
          </fieldset>
          <div class="table-scroll">
            <table class="import-table">
              <thead>
                <tr>
                  <th scope="col">Sheet</th>
                  <th scope="col">First cells</th>
                  <th scope="col">Holds</th>
                </tr>
              </thead>
              <tbody>
                {mapping.sheets.map((m) => {
                  const sheet = sheetOf(m.sheet);
                  const preview = (sheet?.rows ?? [])
                    .slice(m.headerRow, m.headerRow + 1)
                    .flat()
                    .map(cellText)
                    .filter(Boolean)
                    .slice(0, 6)
                    .join(', ');
                  return (
                    <tr key={m.sheet}>
                      <th scope="row">
                        {m.sheet}
                        {sheet?.hidden && <span class="muted"> (hidden)</span>}
                      </th>
                      <td class="sample">{preview || '—'}</td>
                      <td>
                        <select
                          aria-label={`What sheet ${m.sheet} holds`}
                          value={m.role}
                          onChange={(e) => {
                            if (sheet)
                              setSheet(mappingFor(sheet, e.currentTarget.value as SheetRole));
                          }}
                        >
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_NAMES[r]}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <label class="checkbox">
            <input
              type="checkbox"
              checked={mapping.keepRefs}
              onChange={(e) => {
                const keepRefs = e.currentTarget.checked;
                setMapping((m) => m && { ...m, keepRefs });
              }}
            />
            Keep the file's references and categories (e.g. VLN.05a)
          </label>
          <p class="muted small-text">
            Unticked, PwnPoint numbers everything itself and imports no categories.
          </p>
          <div class="dialog-actions">
            <button type="button" onClick={() => onClose()}>
              Cancel
            </button>
            <button
              type="button"
              class="primary"
              disabled={!tables.length}
              onClick={() => setStep('columns')}
            >
              Next: columns
            </button>
          </div>
        </>
      )}

      {step === 'columns' && workbook && active && (
        <>
          <div class="row" role="group" aria-label="Sheet">
            {tables.map((s) => (
              <button
                key={s.sheet}
                type="button"
                class={s.sheet === active.sheet ? 'small primary' : 'small'}
                aria-pressed={s.sheet === active.sheet}
                onClick={() => setTab(s.sheet)}
              >
                {s.sheet}
              </button>
            ))}
          </div>
          <ColumnsTable
            key={active.sheet}
            mapping={active}
            sheet={sheetOf(active.sheet)}
            onChange={setSheet}
          />
          <div class="dialog-actions">
            <button type="button" onClick={() => setStep('sheets')}>
              Back
            </button>
            <button type="button" class="primary" onClick={() => setStep('review')}>
              Next: review
            </button>
          </div>
        </>
      )}

      {(step === 'review' || step === 'importing') && plan && (
        <Review
          plan={plan}
          into={target === 'existing' && current ? current.name : name.trim() || 'Imported audit'}
          errors={errors}
          busy={step === 'importing'}
          onBack={() => {
            setErrors([]);
            setStep('columns');
          }}
          onImport={() => void importNow()}
        />
      )}
    </dialog>
  );
}

function ColumnsTable(props: {
  mapping: SheetMapping;
  sheet: Sheet | undefined;
  onChange: (m: SheetMapping) => void;
}) {
  const { mapping, sheet } = props;
  if (!sheet) return null;
  const fields = FIELDS[mapping.role] as Record<string, string>;
  const headers = sheet.rows[mapping.headerRow] ?? [];
  const width = Math.max(mapping.columns.length, headers.length);
  const setField = (col: number, field: string) => {
    // One column per field: choosing a field takes it from the column that had it.
    const columns = Array.from({ length: width }, (_, c) =>
      c === col ? field : mapping.columns[c] === field ? '' : (mapping.columns[c] ?? ''),
    );
    props.onChange({ ...mapping, columns });
  };
  return (
    <>
      <p class="row">
        <label for="import-header-row">Headers on row</label>
        <select
          id="import-header-row"
          value={mapping.headerRow}
          onChange={(e) => {
            const headerRow = Number(e.currentTarget.value);
            props.onChange({
              ...mapping,
              headerRow,
              columns: suggestColumns(sheet, mapping.role, headerRow),
            });
          }}
        >
          {Array.from({ length: Math.min(10, sheet.rows.length) }, (_, r) => (
            <option key={r} value={r}>
              {r + 1}
            </option>
          ))}
        </select>
        <span class="muted">{ROLE_NAMES[mapping.role]}</span>
      </p>
      <div class="table-scroll">
        <table class="import-table">
          <thead>
            <tr>
              <th scope="col">Column</th>
              <th scope="col">Values</th>
              <th scope="col">PwnPoint field</th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: width }, (_, c) => {
              const header = cellText(headers[c]) || `(column ${columnLetters(c)})`;
              const values = columnValues(sheet, mapping.headerRow, c, 3);
              if (!cellText(headers[c]) && !values.length) return null;
              return (
                <tr key={c}>
                  <th scope="row">
                    <span class="muted">{columnLetters(c)}</span> {header}
                  </th>
                  <td class="sample">{values.join(', ') || '—'}</td>
                  <td>
                    <select
                      aria-label={`PwnPoint field for column ${columnLetters(c)} (${header})`}
                      value={mapping.columns[c] ?? ''}
                      onChange={(e) => setField(c, e.currentTarget.value)}
                    >
                      <option value="">— Ignore —</option>
                      {Object.entries(fields).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Review(props: {
  plan: ImportPlan;
  into: string;
  errors: string[];
  busy: boolean;
  onBack: () => void;
  onImport: () => void;
}) {
  const { plan } = props;
  const missionFields = Object.keys(plan.mission).length;
  const nothing = !plan.findings.length && !plan.scenarios.length && !plan.recommendations.length;
  return (
    <>
      <ul class="import-counts" data-testid="import-counts">
        <li>
          <strong>{plan.findings.length}</strong> vulnerabilities
        </li>
        <li>
          <strong>{plan.scenarios.length}</strong> scenarios
        </li>
        <li>
          <strong>{plan.recommendations.length}</strong> recommendations
        </li>
        <li>
          <strong>{plan.links}</strong> links
        </li>
        <li>
          <strong>{plan.findingCategories.length + plan.recommendationCategories.length}</strong>{' '}
          new categories
        </li>
        <li>
          <strong>{missionFields}</strong> report details
        </li>
      </ul>
      {plan.unorderedScenarios > 0 && (
        <div class="todo" data-testid="import-order-warning">
          <p>
            <strong>Scenario steps are not ordered.</strong> The file does not say in which order an
            attacker chains the vulnerabilities of a scenario: PwnPoint adds them in the order of
            the file. Put each scenario's steps in attack order after the import (
            {plural(plan.unorderedScenarios, 'scenario')} flagged “order to check”).
          </p>
        </div>
      )}
      {plan.problems.length > 0 && (
        <>
          <h3>To check</h3>
          <ul class="import-problems" data-testid="import-problems">
            {plan.problems.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </>
      )}
      <p class="muted">
        Vulnerabilities are imported as <strong>Draft</strong>. Into: <strong>{props.into}</strong>.
      </p>
      <Errors id="import-errors" errors={props.errors} />
      <div class="dialog-actions">
        <button type="button" disabled={props.busy} onClick={props.onBack}>
          Back
        </button>
        <button
          type="button"
          class="primary"
          disabled={props.busy || nothing}
          aria-busy={props.busy}
          onClick={props.onImport}
        >
          {props.busy ? 'Importing…' : 'Import'}
        </button>
      </div>
    </>
  );
}

/** After an import: the audit becomes current, the findings list opens, the result is told. */
export async function afterImport(vault: Vault, result: ImportResult): Promise<void> {
  await refreshAudits(vault, result.project.id);
  setAuditMessage(
    `Imported ${plural(result.findings, 'vulnerability', 'vulnerabilities')}, ${plural(result.scenarios, 'scenario')} and ` +
      `${plural(result.recommendations, 'recommendation')} into ${result.project.name}. ` +
      'Vulnerabilities are drafts; check the scenarios marked “order to check”.',
  );
  location.hash = '#/vulnerabilities';
  // Already on the findings page of that audit: it reloads its list.
  emit('audit-imported');
}

/** A button that picks an .xlsx file and opens the import dialog. */
export function ImportExcelButton(props: {
  vault: Vault;
  current: Project | null;
  label: string;
  class?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  return (
    <>
      <button type="button" class={props.class} onClick={() => input.current?.click()}>
        {props.label}
      </button>
      <input
        ref={input}
        type="file"
        accept={XLSX_ACCEPT}
        hidden
        data-testid="excel-file"
        onChange={(e) => {
          const chosen = e.currentTarget.files?.[0] ?? null;
          e.currentTarget.value = '';
          setFile(chosen);
        }}
      />
      {file && (
        <ImportDialog
          key={`${file.name}-${file.lastModified}`}
          vault={props.vault}
          file={file}
          current={props.current}
          onClose={(result) => {
            setFile(null);
            if (result) void afterImport(props.vault, result);
          }}
        />
      )}
    </>
  );
}
