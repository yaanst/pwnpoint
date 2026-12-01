import { useState } from 'preact/hooks';
import { OpenMissionButton } from '../backup/OpenMission';
import { SaveMissionDialog } from '../backup/SaveMissionDialog';
import type { Vault } from '../storage/vault';
import { refreshAudits } from '../ui/audits';

/** Back up every audit (and the theme) to one file, or restore from an audit/backup file. */
export function BackupSettings({ vault }: { vault: Vault }) {
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  return (
    <section class="panel" aria-labelledby="backup-title">
      <h2 id="backup-title">Backup and audit files</h2>
      <p>
        Browser storage is not a backup: clearing site data, a browser reset or a new computer loses
        it. Save your work to <code>.pwnp</code> files. To save a single audit, use{' '}
        <strong>Save audit file…</strong> in the audit menu next to PwnPoint.
      </p>
      <p class="row">
        <button type="button" onClick={() => setSaving(true)}>
          Back up everything…
        </button>
        <OpenMissionButton
          vault={vault}
          label="Restore from a file…"
          onImported={(_result, text) => {
            setMessage(text);
            void refreshAudits(vault);
          }}
        />
      </p>
      <p role="status">{message}</p>
      {saving && (
        <SaveMissionDialog
          vault={vault}
          project={null}
          onClose={(text) => {
            setSaving(false);
            if (text) setMessage(text);
          }}
        />
      )}
    </section>
  );
}
