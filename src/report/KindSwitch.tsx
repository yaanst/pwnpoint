import type { ReportKind } from './deck';

const KINDS: { kind: ReportKind; label: string }[] = [
  { kind: 'audit', label: 'Audit report' },
  { kind: 'retest', label: 'Retest report' },
];

/** Which of the audit's two reports is shown. Only there once something was retested. */
export function KindSwitch(props: { kind: ReportKind; onChange: (kind: ReportKind) => void }) {
  return (
    <div class="kind-switch" role="group" aria-label="Report shown">
      {KINDS.map(({ kind, label }) => (
        <button
          key={kind}
          type="button"
          class="small"
          aria-pressed={props.kind === kind}
          onClick={() => props.onChange(kind)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
