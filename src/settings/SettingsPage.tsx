import { SlideThemeSettings } from '../slides/SlideThemeSettings';
import type { Vault } from '../storage/vault';
import { PageHeader } from '../ui/PageHeader';
import { SETTINGS_SECTIONS, type SettingsSection, settingsHref } from '../ui/router';
import { AppearanceSettings } from './AppearanceSettings';
import { BackupSettings } from './BackupSettings';
import { SecuritySettings } from './SecuritySettings';

const NAMES: Record<SettingsSection, string> = {
  appearance: 'Appearance',
  template: 'Report template',
  backup: 'Backup',
  security: 'Security',
};

/** What applies to PwnPoint on this computer. What belongs to one audit is in Audit details. */
export function SettingsPage({ vault, section }: { vault: Vault; section: SettingsSection }) {
  return (
    <section aria-labelledby="settings-title">
      <PageHeader
        id="settings-title"
        title="Settings"
        summary={
          <>
            For every audit on this computer. The client, dates and report language of one audit are
            in <a href="#/audit">Audit details</a>.
          </>
        }
      />
      <div class="settings-layout">
        <div class="settings-tabs">
          {SETTINGS_SECTIONS.map((s) => (
            <a key={s} href={settingsHref(s)} aria-current={s === section ? 'true' : undefined}>
              {NAMES[s]}
            </a>
          ))}
        </div>
        <div>
          {section === 'appearance' && <AppearanceSettings />}
          {section === 'template' && <SlideThemeSettings vault={vault} />}
          {section === 'backup' && <BackupSettings vault={vault} />}
          {section === 'security' && <SecuritySettings vault={vault} />}
        </div>
      </div>
    </section>
  );
}
