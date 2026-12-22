import { useState } from 'preact/hooks';
import { OpenMissionButton } from '../backup/OpenMission';
import { createProject } from '../findings/repository';
import { ImportExcelButton } from '../import/ImportDialog';
import type { Vault } from '../storage/vault';
import { refreshAudits, selectAudit, setAuditMessage, upsertAudit } from '../ui/audits';
import { PageHeader } from '../ui/PageHeader';
import { AUDIT_HREF } from '../ui/router';

/** Shown by every audit page while there is no audit: the three ways to get one. */
export function StartScreen({ vault }: { vault: Vault }) {
  const [name, setName] = useState('');
  const create = async () => {
    const p = await createProject(vault, name);
    location.hash = AUDIT_HREF;
    upsertAudit(p);
    selectAudit(p.id);
  };
  return (
    <section aria-labelledby="start-title">
      <PageHeader
        id="start-title"
        title="Start an audit"
        summary="An audit holds the vulnerabilities, scenarios and recommendations of one engagement, and becomes one report. Everything stays on this computer."
      />
      <ul class="start-options">
        <li>
          <h3>New audit</h3>
          <p>Give it a name. You can fill in the client, dates and scope next.</p>
          <form
            class="row"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) void create();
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
        </li>
        <li>
          <h3>Excel workbook</h3>
          <p>
            Bring in vulnerabilities, scenarios, recommendations and audit details from an .xlsx
            file.
          </p>
          <ImportExcelButton vault={vault} current={null} label="Start from an Excel file…" />
        </li>
        <li>
          <h3>Audit file</h3>
          <p>Continue from a .pwnp file saved on this computer or received from a colleague.</p>
          <OpenMissionButton
            vault={vault}
            label="Open audit file…"
            onImported={(result, text) => {
              void refreshAudits(vault, result.projects[0]?.id).then(() => setAuditMessage(text));
            }}
          />
        </li>
      </ul>
    </section>
  );
}
