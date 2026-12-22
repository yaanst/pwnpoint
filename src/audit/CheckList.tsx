import type { ComponentChildren } from 'preact';
import type { Check } from '../report/checks';

/** What is left to do before the report, each with a link to where it is fixed. */
export function CheckList(props: {
  checks: Check[];
  /** Extra control for one check, e.g. "Show slide". */
  action?: (c: Check) => ComponentChildren;
}) {
  const sorted = [...props.checks].sort(
    (a, b) => Number(b.level === 'blocker') - Number(a.level === 'blocker'),
  );
  return (
    <ul class="check-list" data-testid="report-checks">
      {sorted.map((c) => (
        <li key={c.id}>
          <span class={`level ${c.level}`}>{c.level === 'blocker' ? 'Fix first' : 'To do'}</span>
          <span class="text">{c.text}</span>
          {props.action?.(c)}
          {c.href && (
            <a href={c.href} aria-label={`Open: ${c.text}`}>
              Open
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
