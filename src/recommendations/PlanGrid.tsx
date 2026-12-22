import { type Quadrant, QUADRANT_NAMES } from './model';

const GRID: [Quadrant, string][] = [
  ['quick-win', 'Top priority, small effort'],
  ['heavy-project', 'Top priority, large effort'],
  ['side-action', 'Lower priority, small effort'],
  ['can-be-delayed', 'Lower priority, large effort'],
];

/** Where a recommendation lands in the report's action plan. */
export function PlanGrid(props: { quadrant: Quadrant | undefined; reference: string }) {
  return (
    <section aria-labelledby="plan-title">
      <h3 id="plan-title">In the action plan</h3>
      <ul class="plan-grid">
        {GRID.map(([q, meaning]) => {
          const here = q === props.quadrant;
          return (
            <li key={q} class={here ? 'here' : undefined} aria-current={here ? 'true' : undefined}>
              <strong>{QUADRANT_NAMES[q]}</strong>
              <span class="hint">{meaning}</span>
              {here && <span class="ref">{props.reference}</span>}
            </li>
          );
        })}
      </ul>
      {!props.quadrant && <p class="muted">Rate the four criteria to place it.</p>}
    </section>
  );
}
