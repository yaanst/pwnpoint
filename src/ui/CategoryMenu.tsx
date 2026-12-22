import { useEffect, useRef } from 'preact/hooks';
import type { Category } from '../findings/categories';

/** The "▾" next to a "+ New …" button: a record numbered in a category. */
export function CategoryMenu(props: {
  label: string;
  prefix: string;
  categories: Category[];
  onPick: (code: string) => void;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      const menu = ref.current;
      if (menu?.open && !menu.contains(e.target as Node)) menu.open = false;
    };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);
  return (
    <details
      class="split-menu"
      ref={ref}
      onKeyDown={(e) => {
        const menu = ref.current;
        if (e.key === 'Escape' && menu?.open) {
          menu.open = false;
          menu.querySelector('summary')?.focus();
        }
      }}
    >
      <summary class="primary" aria-label={props.label}>
        ▾
      </summary>
      <ul role="list">
        {props.categories.map((c) => (
          <li key={c.code}>
            <button type="button" onClick={() => props.onPick(c.code)}>
              <span class="ref">
                {props.prefix}.{c.code}
              </span>{' '}
              {c.name}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
