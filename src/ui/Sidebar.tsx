import { useEffect, useState } from 'preact/hooks';
import { auditProgress, type StopName } from '../audit/progress';
import { useAuditData } from '../audit/useAuditData';
import type { Vault } from '../storage/vault';
import { notifyVaultChanged } from '../storage/VaultGate';
import { allSaved } from '../findings/pendingSaves';
import { useAudits } from './audits';
import { AuditSwitcher } from './AuditSwitcher';
import { Logo } from './Logo';
import { ConfirmDialog } from './ConfirmDialog';
import { emit } from './events';
import { JumpDialog } from './JumpDialog';
import type { Page } from './router';

const STOPS: { stop: StopName; label: string; href: string; pages: Page['name'][] }[] = [
  { stop: 'details', label: 'Audit details', href: '#/audit', pages: ['audit'] },
  {
    stop: 'findings',
    label: 'Vulnerabilities',
    href: '#/vulnerabilities',
    pages: ['findings', 'finding'],
  },
  {
    stop: 'scenarios',
    label: 'Scenarios',
    href: '#/scenarios',
    pages: ['scenarios', 'scenario'],
  },
  {
    stop: 'recommendations',
    label: 'Recommendations',
    href: '#/recommendations',
    pages: ['recommendations', 'recommendation'],
  },
  { stop: 'report', label: 'Report', href: '#/report', pages: ['report'] },
];

const TOOLS: { label: string; href: string; pages: Page['name'][] }[] = [
  { label: 'Library', href: '#/library', pages: ['library', 'library-entry'] },
  { label: 'CVSS calculator', href: '#/cvss', pages: ['cvss'] },
  { label: 'Settings', href: '#/settings', pages: ['settings'] },
];

/**
 * The app's frame: the current audit as a route with a stop per page, then the tools that are not
 * tied to an audit.
 */
export function Sidebar({ vault, page }: { vault: Vault; page: Page['name'] }) {
  const { project } = useAudits(vault);
  const { data, checks } = useAuditData(vault, project);
  const [unsaved, setUnsaved] = useState(false);
  const [jumping, setJumping] = useState(false);
  const searchable = !!data;
  useEffect(() => {
    if (!searchable) return;
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey)
        return;
      if (document.querySelector('dialog[open]')) return;
      e.preventDefault();
      setJumping(true);
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [searchable]);
  const lockNow = () => {
    vault.lock();
    notifyVaultChanged();
  };
  /** Locks once what is being typed is saved: without the key it could no longer be. */
  const lock = async () => {
    emit('flush-saves');
    if (await allSaved()) lockNow();
    else setUnsaved(true);
  };
  const progress = data && auditProgress(data, checks);
  const current = (pages: Page['name'][]) => (pages.includes(page) ? 'page' : undefined);

  return (
    <div class="sidebar">
      <div class="brand">
        <Logo />
        <h1>PwnPoint</h1>
      </div>
      <AuditSwitcher vault={vault} page={page} />
      {data && (
        <button
          type="button"
          class="jump-button"
          aria-keyshortcuts="Control+K Meta+K"
          onClick={() => setJumping(true)}
        >
          Go to… <kbd aria-hidden="true">Ctrl K</kbd>
        </button>
      )}
      {jumping && data && <JumpDialog audit={data} onClose={() => setJumping(false)} />}
      <nav class="main-nav" aria-label="Main">
        <ol>
          {STOPS.map(({ stop, label, href, pages }) => {
            const p = progress?.[stop];
            const note = !p
              ? ''
              : stop === 'details' || stop === 'report'
                ? p.todo && p.state === 'todo'
                  ? `${p.todo} to do`
                  : ''
                : String(p.count ?? '');
            return (
              <li key={stop}>
                <a
                  href={href}
                  aria-label={label}
                  aria-current={current(pages)}
                  aria-describedby={`nav-${stop}`}
                >
                  <span class={`node ${p?.state ?? 'empty'}-node`} />
                  {label}
                  {/* The number is drawn by the style sheet: the description below says it in full. */}
                  <span
                    class={`count${p?.state === 'todo' && note ? ' todo-count' : ''}`}
                    data-note={note}
                  />
                </a>
                <span id={`nav-${stop}`} class="visually-hidden">
                  {[
                    p?.count !== undefined ? `${p.count} in this audit` : '',
                    p?.todo ? `${p.todo} to do` : '',
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </span>
              </li>
            );
          })}
        </ol>
        <ul>
          {TOOLS.map((t) => (
            <li key={t.href}>
              <a href={t.href} aria-current={current(t.pages)}>
                {t.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div class="sidebar-foot">
        <span>PwnPoint v{__APP_VERSION__}</span>
        {vault.encrypted && (
          <button
            type="button"
            class="small quiet"
            title="Ask for the passphrase again"
            onClick={() => void lock()}
          >
            Lock
          </button>
        )}
      </div>
      {unsaved && (
        <ConfirmDialog
          title="Lock without saving?"
          confirmLabel="Lock and lose the changes"
          danger
          onCancel={() => setUnsaved(false)}
          onConfirm={lockNow}
        >
          <p>
            Your last changes could not be saved, for example because the browser’s storage is full.
            They are still on screen: copy them, or save the audit to a file, before locking.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
