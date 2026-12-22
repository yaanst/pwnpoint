import { useEffect, useState } from 'preact/hooks';

/** Current route from the URL hash, e.g. "#/settings" → "/settings". Defaults to "/". */
export function routeFromHash(hash: string): string {
  const path = hash.replace(/^#/, '');
  return path.startsWith('/') ? path : '/';
}

export const SETTINGS_SECTIONS = ['appearance', 'template', 'backup', 'security'] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export type Page =
  /** Details and state of the current audit: the app's home. */
  | { name: 'audit' }
  | { name: 'findings' }
  | { name: 'finding'; id: string }
  | { name: 'scenarios' }
  | { name: 'scenario'; id: string }
  | { name: 'recommendations' }
  /** `from`: the finding it was opened from, to go back to. */
  | { name: 'recommendation'; id: string; from?: string }
  | { name: 'library' }
  | { name: 'library-entry'; id: string }
  | { name: 'report' }
  | { name: 'cvss' }
  | { name: 'settings'; section: SettingsSection }
  | { name: 'not-found' };

/** Maps a route to a page. Ids are opaque and URL-decoded. */
export function matchRoute(route: string): Page {
  const [path = '', query = ''] = route.split('?', 2);
  const parts = path.split('/').filter(Boolean);
  // "findings" is the address used before vulnerabilities were called so: old links still work.
  if (parts[0] === 'findings') parts[0] = 'vulnerabilities';
  if (parts.length === 0 || (parts.length === 1 && parts[0] === 'audit')) return { name: 'audit' };
  if (parts.length === 1 && parts[0] === 'vulnerabilities') return { name: 'findings' };
  if (parts.length === 1 && parts[0] === 'scenarios') return { name: 'scenarios' };
  if (parts.length === 1 && parts[0] === 'recommendations') return { name: 'recommendations' };
  if (parts.length === 1 && parts[0] === 'library') return { name: 'library' };
  const one = {
    vulnerabilities: 'finding',
    scenarios: 'scenario',
    recommendations: 'recommendation',
    library: 'library-entry',
  };
  if (parts.length === 2 && parts[0] && Object.hasOwn(one, parts[0]) && parts[1]) {
    try {
      const id = decodeURIComponent(parts[1]);
      const name = one[parts[0] as keyof typeof one];
      const from = new URLSearchParams(query).get('from');
      if (name === 'recommendation' && from) return { name, id, from };
      return { name, id } as Page;
    } catch {
      return { name: 'not-found' };
    }
  }
  if (parts.length === 1 && parts[0] === 'report') return { name: 'report' };
  if (parts.length === 1 && parts[0] === 'cvss') return { name: 'cvss' };
  if (parts[0] === 'settings' && parts.length <= 2) {
    const section = SETTINGS_SECTIONS.find((s) => s === (parts[1] ?? 'appearance'));
    if (section) return { name: 'settings', section };
  }
  return { name: 'not-found' };
}

/** The current audit's details: the app's home. */
export const AUDIT_HREF = '#/audit';
export const settingsHref = (section: SettingsSection) =>
  section === 'appearance' ? '#/settings' : `#/settings/${section}`;
export const findingHref = (id: string) => `#/vulnerabilities/${encodeURIComponent(id)}`;
/** The vulnerabilities list. */
export const VULNERABILITIES_HREF = '#/vulnerabilities';
export const scenarioHref = (id: string) => `#/scenarios/${encodeURIComponent(id)}`;
/** `fromFinding`: the editor offers to go back to that finding. */
export const recommendationHref = (id: string, fromFinding?: string) =>
  `#/recommendations/${encodeURIComponent(id)}` +
  (fromFinding ? `?from=${encodeURIComponent(fromFinding)}` : '');

export const LIBRARY_HREF = '#/library';
export const libraryEntryHref = (id: string) => `#/library/${encodeURIComponent(id)}`;

export function useHashRoute(): string {
  const [route, setRoute] = useState(() => routeFromHash(location.hash));
  useEffect(() => {
    const onChange = () => setRoute(routeFromHash(location.hash));
    addEventListener('hashchange', onChange);
    return () => removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
