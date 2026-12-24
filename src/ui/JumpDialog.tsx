import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { type JumpTarget, jumpTargets, searchTargets } from './jump';

const MAX_SHOWN = 50;

/** Goes to any vulnerability, scenario or recommendation of the audit from the keyboard. */
export function JumpDialog(props: {
  audit: Parameters<typeof jumpTargets>[0];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  useEffect(() => ref.current?.showModal(), []);
  const targets = useMemo(() => jumpTargets(props.audit), [props.audit]);
  const found = searchTargets(targets, query);
  const matches = found.slice(0, MAX_SHOWN);
  const optionId = (i: number) => `jump-option-${i}`;
  useEffect(() => {
    document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  const go = (t: JumpTarget | undefined) => {
    if (!t) return;
    props.onClose();
    location.hash = t.href;
  };
  return (
    <dialog
      ref={ref}
      class="dialog jump"
      aria-labelledby="jump-title"
      onCancel={(e) => {
        e.preventDefault();
        props.onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) props.onClose(); // the backdrop
      }}
    >
      <h2 id="jump-title">
        <label for="jump-query">Go to a vulnerability, scenario or recommendation</label>
      </h2>
      <input
        id="jump-query"
        class="wide"
        type="text"
        role="combobox"
        autocomplete="off"
        autofocus
        placeholder="Reference, title or affected asset"
        aria-expanded={matches.length > 0}
        aria-controls="jump-list"
        aria-autocomplete="list"
        aria-activedescendant={matches.length ? optionId(active) : undefined}
        value={query}
        onInput={(e) => {
          setQuery(e.currentTarget.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setActive((a) => Math.min(a + 1, matches.length - 1));
          else if (e.key === 'ArrowUp') setActive((a) => Math.max(a - 1, 0));
          else if (e.key === 'Enter') go(matches[active]);
          else return;
          e.preventDefault();
        }}
      />
      {matches.length > 0 && (
        <ul id="jump-list" role="listbox" aria-labelledby="jump-title" class="jump-list">
          {matches.map((t, i) => (
            <li
              key={t.href}
              id={optionId(i)}
              role="option"
              aria-selected={i === active}
              class={i === active ? 'active' : undefined}
              onClick={() => go(t)}
            >
              <span class="ref">{t.ref}</span> <span class="jump-title">{t.title}</span>{' '}
              <span class="muted small-text">{t.kind}</span>
            </li>
          ))}
        </ul>
      )}
      <p class="muted small-text" role="status">
        {!matches.length
          ? targets.length
            ? 'Nothing matches.'
            : 'This audit is empty.'
          : found.length > matches.length
            ? `The first ${matches.length} of ${found.length}. Type more to narrow it down.`
            : ''}
      </p>
    </dialog>
  );
}
