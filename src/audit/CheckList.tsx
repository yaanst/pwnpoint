import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { Check } from '../report/checks';

/** Checks shown before "Show more". */
const SHOWN = 6;

/** What is left to do before the report, each with a link to where it is fixed. */
export function CheckList(props: {
  checks: Check[];
  /** The page the list is on: its own checks get no link to it. */
  here: string;
  /** Extra control for one check, e.g. "Show slide". */
  action?: (c: Check) => ComponentChildren;
}) {
  const sorted = [...props.checks].sort(
    (a, b) => Number(b.level === 'blocker') - Number(a.level === 'blocker'),
  );
  const [all, setAll] = useState(false);
  const hidden = all || sorted.length <= SHOWN + 1 ? 0 : sorted.length - SHOWN;
  return (
    <>
      <ul class="check-list" data-testid="report-checks">
        {sorted.slice(0, sorted.length - hidden).map((c) => (
          <li key={c.id}>
            <span class={c.level === 'blocker' ? 'level blocker' : 'level'}>
              {c.level === 'blocker' ? 'Fix first' : 'To do'}
            </span>
            <span class="text">{c.text}</span>
            {props.action?.(c)}
            {c.href && c.href !== props.here && (
              <a href={c.href} aria-label={`Open: ${c.text}`}>
                Open
              </a>
            )}
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <button type="button" class="link" onClick={() => setAll(true)}>
          Show {hidden} more
        </button>
      )}
    </>
  );
}
