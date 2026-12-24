import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { ConfirmDialog } from './ConfirmDialog';
import { MarkdownLite } from '../text/MarkdownLite';
import { TextArea } from './textLang';

/** Lines of a textarea → list entries (trimmed, empty lines dropped). */
export function parseLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

interface TextProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  rows?: number;
  /** The label is read by screen readers only (an OptionalField switch above already names it). */
  labelHidden?: boolean;
}

const FORMATTING =
  'Formatting: **bold**, `code`, lines starting with "- " for bullets. For a request or a script, put ``` on the line before and the line after.';

/** Markdown-lite text area with an Edit / Preview switch. */
export function RichTextField({
  id,
  label,
  value,
  onChange,
  hint,
  rows = 5,
  labelHidden,
}: TextProps) {
  const [preview, setPreview] = useState(false);
  return (
    <div class="field">
      <div class="field-head">
        <label for={id} class={labelHidden ? 'visually-hidden' : undefined}>
          {label}
        </label>
        <button
          type="button"
          class="link small"
          aria-pressed={preview}
          aria-controls={id}
          onClick={() => setPreview(!preview)}
        >
          {preview ? 'Edit' : 'Preview'}
        </button>
      </div>
      {preview ? (
        <div class="preview" id={id} data-testid={`${id}-preview`}>
          {value.trim() ? <MarkdownLite text={value} /> : <p class="muted">Nothing yet.</p>}
        </div>
      ) : (
        <TextArea
          id={id}
          rows={rows}
          value={value}
          aria-describedby={`${id}-hint`}
          onInput={(e) => onChange(e.currentTarget.value)}
        />
      )}
      <p class="hint" id={`${id}-hint`}>
        {hint ?? FORMATTING}
      </p>
    </div>
  );
}

/** One entry per line (assets, references). Keeps the raw text while typing. */
export function LinesField(props: {
  id: string;
  label: string;
  hint: string;
  value: string[];
  onChange: (value: string[]) => void;
  labelHidden?: boolean;
}) {
  const [text, setText] = useState(props.value.join('\n'));
  return (
    <div class="field">
      <label for={props.id} class={props.labelHidden ? 'visually-hidden' : undefined}>
        {props.label}
      </label>
      <TextArea
        id={props.id}
        rows={3}
        value={text}
        spellcheck={false}
        aria-describedby={`${props.id}-hint`}
        onInput={(e) => {
          setText(e.currentTarget.value);
          props.onChange(parseLines(e.currentTarget.value));
        }}
      />
      <p class="hint" id={`${props.id}-hint`}>
        {props.hint}
      </p>
    </div>
  );
}

/** Ordered list of Markdown-lite items with add, remove and keyboard-friendly reordering. */
export function StepsField(props: {
  value: string[];
  onChange: (value: string[]) => void;
  labelHidden?: boolean;
}) {
  const steps = props.value;
  const set = (next: string[]) => props.onChange(next);
  const move = (from: number, to: number) => {
    const next = [...steps];
    const [item] = next.splice(from, 1);
    if (item !== undefined) next.splice(to, 0, item);
    set(next);
  };
  return (
    <fieldset class="field">
      <legend class={props.labelHidden ? 'visually-hidden' : undefined}>Steps to reproduce</legend>
      <ol class="steps">
        {steps.map((step, i) => (
          <li key={i}>
            <TextArea
              rows={Math.min(12, Math.max(2, step.split('\n').length))}
              aria-label={`Step ${i + 1}`}
              value={step}
              onInput={(e) => set(steps.map((s, j) => (j === i ? e.currentTarget.value : s)))}
            />
            <span class="row">
              <button
                type="button"
                class="small"
                aria-label={`Move step ${i + 1} up`}
                disabled={i === 0}
                onClick={() => move(i, i - 1)}
              >
                ↑
              </button>
              <button
                type="button"
                class="small"
                aria-label={`Move step ${i + 1} down`}
                disabled={i === steps.length - 1}
                onClick={() => move(i, i + 1)}
              >
                ↓
              </button>
              <button
                type="button"
                class="small"
                aria-label={`Remove step ${i + 1}`}
                onClick={() => set(steps.filter((_, j) => j !== i))}
              >
                ✕
              </button>
            </span>
          </li>
        ))}
      </ol>
      <button type="button" class="small" onClick={() => set([...steps, ''])}>
        + Add step
      </button>
      {steps.length > 0 && <p class="hint">{FORMATTING}</p>}
    </fieldset>
  );
}

/**
 * An optional field behind a small switch, off by default to save space. A field with content
 * opens switched on; switching it off asks first, then empties it, so "off" always means "not on
 * the slide".
 */
export function OptionalField(props: {
  label: string;
  /** True when the field has content. */
  filled: boolean;
  onClear: () => void;
  children: ComponentChildren;
}) {
  const [on, setOn] = useState(props.filled);
  const [ask, setAsk] = useState(false);
  const toggle = () => {
    if (!on) setOn(true);
    else if (props.filled) setAsk(true);
    else setOn(false);
  };
  return (
    <div class={on ? 'optional-field on' : 'optional-field'}>
      <button type="button" role="switch" aria-checked={on} class="switch" onClick={toggle}>
        <span class="switch-track" aria-hidden="true">
          <span class="switch-thumb" />
        </span>
        {props.label}
      </button>
      {on && props.children}
      {ask && (
        <ConfirmDialog
          title={`Remove the ${props.label.toLowerCase()}?`}
          confirmLabel="Remove"
          danger
          onCancel={() => setAsk(false)}
          onConfirm={() => {
            props.onClear();
            setAsk(false);
            setOn(false);
          }}
        >
          <p>Its content is deleted and no longer shown on the slide.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
