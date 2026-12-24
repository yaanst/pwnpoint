import { useEffect, useState } from 'preact/hooks';
import { SaveMissionDialog } from '../backup/SaveMissionDialog';
import { findingSeverity, type Project, SEVERITY_VIEWS } from '../findings/model';
import { useAutosave } from '../findings/useAutosave';
import {
  EMPTY_MISSION,
  type MissionDetails,
  type SecurityLevel,
  SECURITY_LEVEL_RULES,
  securitySentence,
  securityStatus,
  DATE,
} from '../report/mission';
import { saveMission } from '../report/repository';
import { hasRetest, retestView } from '../report/retest';
import { scenarioRef } from '../scenarios/model';
import { scenarioSeverity } from '../scenarios/rating';
import type { SlideTheme } from '../slides/theme';
import { loadTheme } from '../slides/themeStore';
import type { FileState, Vault } from '../storage/vault';
import { setAuditMessage, upsertAudit, useAudits } from '../ui/audits';
import { LinesField, RichTextField } from '../ui/fields';
import { FormSection } from '../ui/FormSection';
import { PageHeader } from '../ui/PageHeader';
import { plural } from '../ui/plural';
import { SAVE_TEXT } from '../ui/saveText';
import { scenarioHref } from '../ui/router';
import { SeverityBadge } from '../ui/SeverityBadge';
import { CheckList } from './CheckList';
import { LevelChoice } from './LevelChoice';
import { StartScreen } from './StartScreen';
import { type AuditData, useAuditData } from './useAuditData';
import { TextArea } from '../ui/textLang';

const LEVEL_CLASS: Record<SecurityLevel, string> = {
  Satisfactory: 'sev-low',
  Pass: 'sev-medium',
  'Improvements required': 'sev-high',
  Unsatisfactory: 'sev-critical',
};

/** The current audit: where it stands, then everything the report says about the engagement. */
export function AuditPage({ vault }: { vault: Vault }) {
  const { projects, project } = useAudits(vault);
  if (!projects) return <p aria-busy="true">Loading…</p>;
  if (!project) return <StartScreen vault={vault} />;
  return <AuditDetails key={project.id} vault={vault} project={project} />;
}

const DAY = 24 * 60 * 60 * 1000;

/** Whether a file on disk has the latest work: a browser can lose its storage. */
function FileStatus({ file: { changedAt, savedAt } }: { file: FileState }) {
  if (!changedAt) return null;
  if (savedAt && savedAt >= changedAt) {
    return (
      <span class="muted" data-testid="file-status">
        The audit file is up to date.
      </span>
    );
  }
  const last = savedAt && new Date(savedAt).toLocaleString();
  return (
    <span
      class={!savedAt || Date.now() - savedAt > DAY ? 'badge state needs-action' : 'muted'}
      data-testid="file-status"
    >
      {last ? `Changed since it was saved to a file (${last}).` : 'Never saved to a file.'}
    </span>
  );
}

/** The field of this page that settles a check. */
const FIELDS: Record<string, string | undefined> = {
  'no-client': 'm-client',
  'no-product': 'm-product',
  'no-dates': 'm-from',
  'date-order': 'm-from',
  'no-reason': 'm-reason',
  'severe-mismatch': 'm-level',
  'level-note': 'm-level-note',
  'retest-severe': 'm-retest-level',
  'retest-level': 'm-retest-level',
  'retest-level-note': 'm-retest-level-note',
};

function AuditDetails({ vault, project }: { vault: Vault; project: Project }) {
  const [m, setM] = useState<MissionDetails>({ ...EMPTY_MISSION, ...project.mission });
  const [saving, setSaving] = useState(false);
  const [theme, setTheme] = useState<SlideTheme | null>(null);
  useEffect(() => void loadTheme(vault).then(setTheme), [vault]);
  const autosave = useAutosave(m, async (value) =>
    upsertAudit(await saveMission(vault, project.id, value)),
  );
  const update = (patch: Partial<MissionDetails>) => setM((prev) => ({ ...prev, ...patch }));
  /** Sets an option, or removes it to follow the report template again. */
  const option = (key: 'language' | 'footerText', value: string) =>
    setM((prev) => {
      const { [key]: _old, ...rest } = prev;
      return value ? ({ ...rest, [key]: value } as MissionDetails) : rest;
    });
  /** Sets a level, or goes back to the one of the scenarios: its explanation goes with it. */
  const chooseLevel = (
    level: 'securityLevel' | 'retestLevel',
    note: 'securityLevelNote' | 'retestLevelNote',
    value: string,
  ) =>
    setM((prev) => {
      const { [level]: _level, [note]: why, ...rest } = prev;
      return value
        ? ({ ...rest, [level]: value, ...(why ? { [note]: why } : {}) } as MissionDetails)
        : rest;
    });
  const { data, checks } = useAuditData(vault, { ...project, mission: m });
  const status = securityStatus(data?.scenarios ?? [], m);
  const retest = data && hasRetest(data.findings) ? retestView({ ...data, mission: m }) : null;

  const text = (key: keyof MissionDetails, label: string, placeholder = '') => (
    <div class="field">
      <label for={`m-${key}`}>{label}</label>
      <input
        id={`m-${key}`}
        type="text"
        placeholder={placeholder}
        value={m[key] as string}
        onInput={(e) => update({ [key]: e.currentTarget.value })}
      />
    </div>
  );
  const date = (key: 'from' | 'to', label: string) => (
    <div class="field">
      <label for={`m-${key}`}>{label}</label>
      <input
        id={`m-${key}`}
        type="date"
        value={m[key]}
        max="9999-12-31"
        onInput={(e) => {
          const day = e.currentTarget.value;
          if (!day || DATE.test(day)) update({ [key]: day });
        }}
      />
    </div>
  );
  const templateLanguage = theme?.language === 'fr' ? 'French' : 'English';

  return (
    <section aria-labelledby="audit-title">
      <PageHeader
        id="audit-title"
        title="Audit details"
        summary="What this audit is, for whom, and what it concludes. It fills the first slides of the report."
        meta={
          <>
            <span class="muted" role="status" data-testid="save-status">
              {SAVE_TEXT[autosave.status]}
            </span>
            {data && <FileStatus file={data.file} />}
          </>
        }
        actions={
          <button
            type="button"
            title="Browser storage is not a backup: keep a copy of the audit in a file"
            onClick={() => setSaving(true)}
          >
            Save audit file…
          </button>
        }
      />

      <div class="panel audit-result">
        <Result data={data} status={status} />
        <div>
          <h3>Before the report</h3>
          {!data ? (
            <p aria-busy="true">Checking…</p>
          ) : checks.length ? (
            <CheckList
              checks={checks}
              here="#/audit"
              action={(c) => {
                const field = FIELDS[c.id];
                return (
                  field && (
                    <button
                      type="button"
                      class="link"
                      onClick={() => document.getElementById(field)?.focus()}
                    >
                      Fill in
                    </button>
                  )
                );
              }}
            />
          ) : (
            <p>
              Nothing left to do. <a href="#/report">Go to the report</a>
            </p>
          )}
        </div>
      </div>

      <FormSection title="Engagement" hint="Shown on the cover and the first slides.">
        <div class="fields-2">
          {text('client', 'Client')}
          {text('product', 'Product or system', 'e.g. Customer portal')}
          {text('auditType', 'Assessment type', 'e.g. Internal penetration test')}
          {text('infraType', 'Infrastructure type', 'e.g. On-premises, cloud, hybrid')}
          {date('from', 'First day')}
          {date('to', 'Last day')}
          {text('leadAuditor', 'Lead auditor')}
        </div>
        <LinesField
          id="m-auditors"
          label="Auditors"
          hint="One per line."
          value={m.auditors}
          onChange={(auditors) => update({ auditors })}
        />
        <div class="field">
          <label for="m-scope">Scope</label>
          <TextArea
            id="m-scope"
            rows={2}
            value={m.scope}
            onInput={(e) => update({ scope: e.currentTarget.value })}
          />
        </div>
        <RichTextField
          id="m-comments"
          label="Comments"
          rows={3}
          value={m.comments}
          onChange={(comments) => update({ comments })}
        />
      </FormSection>

      <FormSection title="Conclusion" hint="The executive summary: one slide.">
        <p data-testid="security-sentence">
          <em>{securitySentence(m, status.level)}</em>
        </p>
        {data && (
          <LevelChoice
            id="m-level"
            label="Security level"
            source="From the attack scenarios"
            status={status}
            level={m.securityLevel}
            note={m.securityLevelNote}
            onLevel={(v) => chooseLevel('securityLevel', 'securityLevelNote', v)}
            onNote={(securityLevelNote) => update({ securityLevelNote })}
          />
        )}
        <div class="field">
          <label for="m-reason">Why (completes the sentence above)</label>
          <TextArea
            id="m-reason"
            rows={2}
            placeholder="e.g. an attacker on the guest Wi-Fi can become domain admin"
            value={m.securityLevelReason}
            onInput={(e) => update({ securityLevelReason: e.currentTarget.value })}
          />
        </div>
        <LinesField
          id="m-strengths"
          label="Strengths"
          hint="One per line."
          value={m.strengths}
          onChange={(strengths) => update({ strengths })}
        />
        <LinesField
          id="m-weaknesses"
          label="Areas of improvement"
          hint="One per line."
          value={m.weaknesses}
          onChange={(weaknesses) => update({ weaknesses })}
        />
      </FormSection>

      {retest && (
        <FormSection
          title="Retest"
          hint="The first slide of the retest report, a report of its own with only what changed."
        >
          <p data-testid="retest-summary">
            {plural(retest.counts.fixed, 'vulnerability', 'vulnerabilities')} fixed out of{' '}
            {retest.findings.length}
            {retest.scenarios.length > 0 &&
              `, ${plural(retest.scenarios.filter((s) => s.state === 'broken').length, 'scenario')} no longer possible out of ${retest.scenarios.length}`}
            {retest.before && (
              <>
                . Security level: {retest.before} → <strong>{retest.after ?? 'Not rated'}</strong>
              </>
            )}
            .
          </p>
          <LevelChoice
            id="m-retest-level"
            label="Security level after the retest"
            source="From the scenarios still possible"
            status={retest.afterStatus}
            level={m.retestLevel}
            note={m.retestLevelNote}
            onLevel={(v) => chooseLevel('retestLevel', 'retestLevelNote', v)}
            onNote={(retestLevelNote) => update({ retestLevelNote })}
          />
          <RichTextField
            id="m-retest"
            label="Conclusion of the retest"
            rows={3}
            value={m.retestSummary ?? ''}
            onChange={(retestSummary) => update({ retestSummary })}
          />
        </FormSection>
      )}

      <FormSection
        title="Report options"
        hint="For this audit only. Fonts, colours and logos are in the report template."
      >
        <div class="fields-2">
          <div class="field">
            <label for="m-language">Report language</label>
            <select
              id="m-language"
              value={m.language ?? ''}
              onChange={(e) => option('language', e.currentTarget.value)}
            >
              <option value="">Report template’s ({templateLanguage})</option>
              <option value="en">English</option>
              <option value="fr">Français</option>
            </select>
          </div>
          {text('version', 'Report version', '1.0')}
          <div class="field full">
            <label for="m-footer">Footer text</label>
            <input
              id="m-footer"
              type="text"
              maxLength={200}
              placeholder={theme?.footerText ?? ''}
              value={m.footerText ?? ''}
              aria-describedby="m-footer-hint"
              onInput={(e) => option('footerText', e.currentTarget.value)}
            />
            <p class="hint" id="m-footer-hint">
              Empty: the report template’s footer.
            </p>
          </div>
        </div>
        <label class="checkbox">
          <input
            type="checkbox"
            checked={m.sectionAgendas !== false}
            onChange={(e) => update({ sectionAgendas: e.currentTarget.checked })}
          />
          Repeat the agenda before each section
        </label>
        <label class="checkbox">
          <input
            type="checkbox"
            checked={m.appendix !== false}
            onChange={(e) => update({ appendix: e.currentTarget.checked })}
          />
          Add the appendix with the rating scales
        </label>
      </FormSection>

      {saving && (
        <SaveMissionDialog
          vault={vault}
          project={project}
          onClose={(result) => {
            setSaving(false);
            if (result) setAuditMessage(result);
          }}
        />
      )}
    </section>
  );
}

function Result(props: { data: AuditData | null; status: ReturnType<typeof securityStatus> }) {
  const { data, status } = props;
  const counts = SEVERITY_VIEWS.map((s) => ({
    s,
    n: (data?.findings ?? []).filter((f) => findingSeverity(f) === s).length,
  })).filter((c) => c.n);
  return (
    <div>
      <h3>Security level</h3>
      {status.level ? (
        <>
          <span
            class={`badge level-badge ${LEVEL_CLASS[status.level]}`}
            data-testid="security-level"
          >
            {status.level}
          </span>
          <p class="hint" data-testid="security-basis">
            {status.chosen ? (
              <>
                Chosen by you:{' '}
                {status.fromScenarios
                  ? `the attack scenarios alone give ${status.fromScenarios}`
                  : 'no attack scenario is rated'}
              </>
            ) : (
              <>
                {SECURITY_LEVEL_RULES[status.level]}. Set by{' '}
                {status.worst.map((s, i) => (
                  <span key={s.id}>
                    {i > 0 && ', '}
                    <a href={scenarioHref(s.id)}>{scenarioRef(s)}</a>
                    {s.exploitability && s.impact
                      ? ` (${scenarioSeverity(s.exploitability, s.impact)})`
                      : ''}
                  </span>
                ))}
              </>
            )}
            .
          </p>
        </>
      ) : (
        <>
          <span class="badge level-badge not-rated" data-testid="security-level">
            Not rated
          </span>
          <p class="hint" data-testid="security-basis">
            No rated attack scenario yet: the worst one sets the level. Without scenarios, choose it
            below.
          </p>
        </>
      )}
      {counts.length > 0 && (
        <ul class="severity-counts" aria-label="Vulnerabilities by severity">
          {counts.map(({ s, n }) => (
            <li key={s}>
              <SeverityBadge severity={s} score={String(n)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
