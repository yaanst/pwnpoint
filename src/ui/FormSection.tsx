import type { ComponentChildren } from 'preact';

/** A named part of a long form. */
export function FormSection(props: {
  title: string;
  hint?: string;
  id?: string;
  children: ComponentChildren;
}) {
  return (
    <section class="form-section" id={props.id} aria-label={props.title}>
      <header>
        <h3>{props.title}</h3>
        {props.hint && <p>{props.hint}</p>}
      </header>
      <div>{props.children}</div>
    </section>
  );
}
