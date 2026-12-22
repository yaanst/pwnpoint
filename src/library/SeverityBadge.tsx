import { severityLabel } from '../findings/model';
import { entrySeverity, type LibraryEntry } from './model';

export function SeverityBadge({ entry }: { entry: LibraryEntry }) {
  const severity = entrySeverity(entry);
  return <span class={`badge sev-${severity.toLowerCase()}`}>{severityLabel(severity)}</span>;
}
