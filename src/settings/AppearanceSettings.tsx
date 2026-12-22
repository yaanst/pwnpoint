import { useState } from 'preact/hooks';
import { type ColorScheme, loadColorScheme, saveColorScheme } from '../ui/prefs';

const LABELS: Record<ColorScheme, string> = {
  system: 'Same as the system',
  light: 'Light',
  dark: 'Dark',
};

/** Light / dark mode for the app (slides keep their own theme colours). */
export function AppearanceSettings() {
  const [scheme, setScheme] = useState<ColorScheme>(loadColorScheme());
  return (
    <section class="panel" aria-labelledby="appearance-title">
      <h2 id="appearance-title">Appearance</h2>
      <fieldset class="choices">
        <legend>Colour mode</legend>
        {(Object.keys(LABELS) as ColorScheme[]).map((s) => (
          <label key={s} class="checkbox">
            <input
              type="radio"
              name="color-scheme"
              checked={scheme === s}
              onChange={() => {
                setScheme(s);
                saveColorScheme(s);
              }}
            />
            {LABELS[s]}
          </label>
        ))}
      </fieldset>
      <p class="muted">Slides always use the report template’s colours, whatever the mode.</p>
    </section>
  );
}
