import { type ComponentChildren, createContext, type TextareaHTMLAttributes } from 'preact';
import { useContext, useEffect, useState } from 'preact/hooks';
import type { SlideLanguage } from '../slides/theme';
import { loadTheme } from '../slides/themeStore';
import type { Vault } from '../storage/vault';
import { useAudits } from './audits';
import { on } from './events';

const TextLang = createContext<SlideLanguage | undefined>(undefined);

/**
 * Language of the text typed in the page, for the `lang` of its fields: the browser then checks
 * the spelling in the language of the report, not of the app.
 */
export const useTextLang = () => useContext(TextLang);

/** The language of the current audit's report: its own, else the template's. */
export function AuditTextLang(props: { vault: Vault; children: ComponentChildren }) {
  const { vault, children } = props;
  const { project } = useAudits(vault);
  const [template, setTemplate] = useState<SlideLanguage>();
  useEffect(() => {
    const load = () =>
      void loadTheme(vault).then(
        (t) => setTemplate(t.language),
        () => undefined, // Locked while loading.
      );
    load();
    return on('theme-changed', load);
  }, [vault]);
  return (
    <TextLang.Provider value={project?.mission?.language ?? template}>{children}</TextLang.Provider>
  );
}

/** Another language for a part of the page, e.g. a library entry's own. */
export const TextLangProvider = TextLang.Provider;

/** A text area for the report's text, in the report's language. */
export function TextArea(props: TextareaHTMLAttributes) {
  return <textarea lang={useTextLang()} {...props} />;
}
