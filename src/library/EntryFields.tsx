import { DEFAULT_CATEGORIES } from '../findings/categories';
import { LinesField, RichTextField, StepsField } from '../ui/fields';
import { TextLangProvider } from '../ui/textLang';
import {
  LANGUAGE_NAMES,
  type LibraryEntry,
  type LibraryLanguage,
  type LibraryRecommendation,
} from './model';

/** The text fields of an entry, shared by the entry page and the "Save to library" dialog. */
export function EntryFields(props: {
  value: LibraryEntry;
  onChange: (value: LibraryEntry) => void;
}) {
  const { value: e, onChange } = props;
  const update = (patch: Partial<LibraryEntry>) => onChange({ ...e, ...patch });
  const setRecommendation = (patch: Partial<LibraryRecommendation>) => {
    const { recommendation, ...rest } = e;
    const next = { title: '', description: '', ...recommendation, ...patch };
    onChange(next.title || next.description ? { ...rest, recommendation: next } : rest);
  };
  const known = DEFAULT_CATEGORIES.some((c) => c.code === e.category);
  return (
    <TextLangProvider value={e.language}>
      <div class="field">
        <label for="lib-title">Title</label>
        <input
          id="lib-title"
          type="text"
          placeholder="e.g. SMB signing not required"
          value={e.title}
          onInput={(ev) => update({ title: ev.currentTarget.value })}
        />
      </div>
      <div class="row">
        <div class="field">
          <label for="lib-category">Category</label>
          <select
            id="lib-category"
            value={e.category ?? ''}
            onChange={(ev) => {
              const { category: _old, ...rest } = e;
              const code = ev.currentTarget.value;
              onChange(code ? { ...rest, category: code } : rest);
            }}
          >
            <option value="">None</option>
            {DEFAULT_CATEGORIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}: {c.name}
              </option>
            ))}
            {e.category && !known && <option value={e.category}>{e.category}</option>}
          </select>
        </div>
        <div class="field">
          <label for="lib-language">Language</label>
          <select
            id="lib-language"
            value={e.language}
            onChange={(ev) => update({ language: ev.currentTarget.value as LibraryLanguage })}
          >
            {Object.entries(LANGUAGE_NAMES).map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <RichTextField
        id="lib-description"
        label="Description"
        value={e.description}
        onChange={(description) => update({ description })}
      />
      <RichTextField
        id="lib-impact"
        label="Impact"
        rows={3}
        value={e.impact}
        onChange={(impact) => update({ impact })}
      />
      <StepsField value={e.steps} onChange={(steps) => update({ steps })} />
      <LinesField
        id="lib-references"
        label="References"
        hint="One per line, e.g. CWE-89. Stored as text, never opened."
        value={e.references}
        onChange={(references) => update({ references })}
      />
      <fieldset class="field">
        <legend>Recommendation</legend>
        <div class="field">
          <label for="lib-rec-title">Recommendation title</label>
          <input
            id="lib-rec-title"
            type="text"
            placeholder="e.g. Require SMB signing on all Windows hosts"
            value={e.recommendation?.title ?? ''}
            onInput={(ev) => setRecommendation({ title: ev.currentTarget.value })}
          />
        </div>
        <RichTextField
          id="lib-rec-description"
          label="Recommendation description"
          rows={3}
          value={e.recommendation?.description ?? ''}
          onChange={(description) => setRecommendation({ description })}
        />
      </fieldset>
    </TextLangProvider>
  );
}
