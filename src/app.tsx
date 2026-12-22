import { useEffect, useState } from 'preact/hooks';
import { type BaseMetrics } from './cvss/cvss31';
import { CvssCalculator } from './cvss/CvssCalculator';
import type { EnvMetrics } from './cvss/environmental';
import { FindingEditorPage } from './findings/FindingEditor';
import { FindingsPage } from './findings/FindingsPage';
import { LibraryEntryPage } from './library/LibraryEntryPage';
import { LibraryPage } from './library/LibraryPage';
import { ScenarioEditorPage } from './scenarios/ScenarioEditor';
import { ScenariosPage } from './scenarios/ScenariosPage';
import { RecommendationEditorPage } from './recommendations/RecommendationEditor';
import { RecommendationsPage } from './recommendations/RecommendationsPage';
import { ReportPage } from './report/ReportPage';
import { DEFAULT_CVSS } from './findings/model';
import { guardUnloadWhileSaving } from './findings/pendingSaves';
import { AppearanceSettings } from './settings/AppearanceSettings';
import { BackupSettings } from './settings/BackupSettings';
import { SecuritySettings } from './settings/SecuritySettings';
import { SlideThemeSettings } from './slides/SlideThemeSettings';
import type { Vault } from './storage/vault';
import { VaultGate } from './storage/VaultGate';
import { setAuditMessage, useAudits } from './ui/audits';
import { AuditSwitcher } from './ui/AuditSwitcher';
import { matchRoute, type Page, useHashRoute } from './ui/router';

export function App() {
  const page = matchRoute(useHashRoute());
  const [metrics, setMetrics] = useState<BaseMetrics>(DEFAULT_CVSS);
  const [env, setEnv] = useState<EnvMetrics>({});
  useEffect(guardUnloadWhileSaving, []);
  const current = (names: Page['name'][]) => (names.includes(page.name) ? 'page' : undefined);

  const render = (vault: Vault) => {
    switch (page.name) {
      case 'findings':
        return <FindingsPage vault={vault} />;
      case 'finding':
        return <FindingEditorPage vault={vault} id={page.id} />;
      case 'scenarios':
        return <ScenariosPage vault={vault} />;
      case 'scenario':
        return <ScenarioEditorPage vault={vault} id={page.id} />;
      case 'recommendations':
        return <RecommendationsPage vault={vault} />;
      case 'recommendation':
        return <RecommendationEditorPage vault={vault} id={page.id} from={page.from} />;
      case 'library':
        return <LibraryPage vault={vault} />;
      case 'library-entry':
        return <LibraryEntryPage vault={vault} id={page.id} />;
      case 'report':
        return <ReportPage vault={vault} />;
      case 'cvss':
        return (
          <CvssCalculator value={metrics} onChange={setMetrics} env={env} onEnvChange={setEnv} />
        );
      case 'settings':
        return (
          <div class="stack-sections">
            <AppearanceSettings />
            <SlideThemeSettings vault={vault} />
            <BackupSettings vault={vault} />
            <SecuritySettings vault={vault} />
          </div>
        );
      default:
        return (
          <p role="alert">
            This page does not exist. <a href="#/vulnerabilities">Go to vulnerabilities</a>
          </p>
        );
    }
  };

  return (
    <VaultGate
      frame={(vault, content) => (
        <>
          <header class="shell topbar">
            <div class="brand">
              <h1>PwnPoint</h1>
              {vault && <AuditSwitcher vault={vault} page={page.name} />}
            </div>
            {vault && (
              <nav aria-label="Main">
                <a href="#/vulnerabilities" aria-current={current(['findings', 'finding'])}>
                  Vulnerabilities
                </a>
                <a href="#/scenarios" aria-current={current(['scenarios', 'scenario'])}>
                  Scenarios
                </a>
                <a
                  href="#/recommendations"
                  aria-current={current(['recommendations', 'recommendation'])}
                >
                  Recommendations
                </a>
                <a href="#/report" aria-current={current(['report'])}>
                  Report
                </a>
                <a href="#/cvss" aria-current={current(['cvss'])}>
                  CVSS calculator
                </a>
                <a href="#/settings" aria-current={current(['settings'])}>
                  Settings
                </a>
              </nav>
            )}
          </header>
          <main class="shell">
            {vault && <AuditMessage vault={vault} />}
            {content}
          </main>
          <footer class="shell footer">PwnPoint v{__APP_VERSION__}</footer>
        </>
      )}
    >
      {render}
    </VaultGate>
  );
}

/** Result of the last audit action (file saved or opened), dismissible. */
function AuditMessage({ vault }: { vault: Vault }) {
  const { message } = useAudits(vault);
  return (
    <div class="audit-message" role="status">
      {message && (
        <p class="row spread">
          <span>{message}</span>
          <button type="button" class="small" onClick={() => setAuditMessage('')}>
            Dismiss
          </button>
        </p>
      )}
    </div>
  );
}
