import { LABELS } from '../slides/theme';
import type { Scenario } from './model';
import { scenarioSeverity, SEVERITY_COLOURS } from './rating';

const S = LABELS.en.scenario;

/** A scenario's severity (Minor … Severe), or "Not rated" until both ratings are set. */
export function ScenarioSeverityBadge(props: {
  scenario: Pick<Scenario, 'exploitability' | 'impact'>;
  testId?: string;
}) {
  const { exploitability: e, impact: i } = props.scenario;
  if (!e || !i) {
    return (
      <span class="badge not-rated" data-testid={props.testId}>
        {S.notRated}
      </span>
    );
  }
  const severity = scenarioSeverity(e, i);
  return (
    <span
      class={`badge sev-${SEVERITY_COLOURS[severity].toLowerCase()}`}
      data-testid={props.testId}
    >
      {S.levels.severity[severity]}
    </span>
  );
}
