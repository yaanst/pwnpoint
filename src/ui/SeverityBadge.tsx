import { type SeverityView, severityLabel } from '../findings/model';

/** The only way a vulnerability's severity is shown in the app. */
export function SeverityBadge(props: {
  severity: SeverityView;
  /** CVSS score shown after the name. */
  score?: string | undefined;
  testId?: string;
}) {
  return (
    <span class={`badge sev-${props.severity.toLowerCase()}`} data-testid={props.testId}>
      {severityLabel(props.severity)}
      {props.score ? ` ${props.score}` : ''}
    </span>
  );
}
