import type { ComponentChildren } from 'preact';

/**
 * The top of every page: title, one line on what it is for, and its actions on the right (one
 * primary at most). Editors add a way back, the record's reference and its state.
 */
export function PageHeader(props: {
  id: string;
  title: string;
  reference?: string;
  summary?: ComponentChildren;
  back?: { href: string; label: string };
  /** State of the record: severity, status, saved or not. */
  meta?: ComponentChildren;
  actions?: ComponentChildren;
}) {
  return (
    <header class="page-header">
      <div>
        {props.back && (
          <p class="back">
            <a href={props.back.href}>← {props.back.label}</a>
          </p>
        )}
        <h2 id={props.id}>
          {props.reference && <span class="ref">{props.reference} </span>}
          {props.title}
        </h2>
        {props.summary && <p class="summary">{props.summary}</p>}
        {props.meta && <div class="page-meta">{props.meta}</div>}
      </div>
      {props.actions && <div class="page-actions">{props.actions}</div>}
    </header>
  );
}
