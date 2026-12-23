import { Fragment } from 'preact';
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
import { AuditPage } from './audit/AuditPage';
import { SettingsPage } from './settings/SettingsPage';
import type { Vault } from './storage/vault';
import { VaultGate } from './storage/VaultGate';
import { setAuditMessage, useAudits } from './ui/audits';
import { on } from './ui/events';
import { Logo } from './ui/Logo';
import { PageHeader } from './ui/PageHeader';
import { matchRoute, useHashRoute } from './ui/router';
import { Sidebar } from './ui/Sidebar';
import { AuditTextLang } from './ui/textLang';

export function App() {
  const page = matchRoute(useHashRoute());
  const [metrics, setMetrics] = useState<BaseMetrics>(DEFAULT_CVSS);
  const [env, setEnv] = useState<EnvMetrics>({});
  useEffect(guardUnloadWhileSaving, []);
  // An imported or restored audit may replace what the page shows: open the page again.
  const [imports, setImports] = useState(0);
  useEffect(() => on('audit-imported', () => setImports((n) => n + 1)), []);

  const pageOf = (vault: Vault) => {
    switch (page.name) {
      case 'audit':
        return <AuditPage vault={vault} />;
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
          <section aria-labelledby="cvss-title">
            <PageHeader
              id="cvss-title"
              title="CVSS calculator"
              summary="For a quick score. Nothing here is saved: a vulnerability has its own calculator."
            />
            <CvssCalculator value={metrics} onChange={setMetrics} env={env} onEnvChange={setEnv} />
          </section>
        );
      case 'settings':
        return <SettingsPage vault={vault} section={page.section} />;
      default:
        return (
          <p role="alert">
            This page does not exist. <a href="#/audit">Go to the audit</a>
          </p>
        );
    }
  };

  const render = (vault: Vault) => (
    <AuditTextLang vault={vault}>
      <Fragment key={imports}>{pageOf(vault)}</Fragment>
    </AuditTextLang>
  );

  return (
    <VaultGate
      frame={(vault, content) =>
        vault ? (
          <div class="app">
            <a
              class="skip-link"
              href="#main"
              onClick={(e) => {
                e.preventDefault(); // the hash is the route
                document.getElementById('main')?.focus();
              }}
            >
              Skip to content
            </a>
            <Sidebar vault={vault} page={page.name} />
            <main class="main" id="main" tabIndex={-1}>
              <AuditMessage vault={vault} />
              {content}
            </main>
          </div>
        ) : (
          <div class="gate">
            <div class="brand">
              <Logo size={36} />
              <h1>PwnPoint</h1>
            </div>
            <main>{content}</main>
            <footer class="muted small-text">PwnPoint v{__APP_VERSION__}</footer>
          </div>
        )
      }
    >
      {render}
    </VaultGate>
  );
}

/** Result of the last audit action (file saved or opened), dismissible. */
function AuditMessage({ vault }: { vault: Vault }) {
  const { message } = useAudits(vault);
  // It answers the last action, so it goes when the auditor moves on. An action that opens a page
  // itself (an import) does so at once: that move does not count.
  useEffect(() => {
    if (!message) return;
    const shown = Date.now();
    const leave = () => {
      if (Date.now() - shown > 1000) setAuditMessage('');
    };
    addEventListener('hashchange', leave);
    return () => removeEventListener('hashchange', leave);
  }, [message]);
  return (
    <div role="status">
      {message && (
        <div class="notice done">
          <p class="row spread">
            <span>{message}</span>
            <button type="button" class="small" onClick={() => setAuditMessage('')}>
              Dismiss
            </button>
          </p>
        </div>
      )}
    </div>
  );
}
