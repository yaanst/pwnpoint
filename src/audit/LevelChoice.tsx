import { type SecurityLevel, SECURITY_LEVELS, type SecurityStatus } from '../report/mission';
import { TextArea } from '../ui/textLang';

/**
 * The security level: the one worked out from the attack scenarios, or the auditor's own. Going
 * against the scenarios takes an explanation, which is printed in the report.
 */
export function LevelChoice(p: {
  id: string;
  label: string;
  /** What gives the level when the auditor chooses none. */
  source: string;
  status: Pick<SecurityStatus, 'fromScenarios' | 'unexplained'>;
  level: SecurityLevel | undefined;
  note: string | undefined;
  onLevel: (level: string) => void;
  onNote: (note: string) => void;
}) {
  const { fromScenarios } = p.status;
  return (
    <>
      <div class="field">
        <label for={p.id}>{p.label}</label>
        <select id={p.id} value={p.level ?? ''} onChange={(e) => p.onLevel(e.currentTarget.value)}>
          <option value="">{fromScenarios ? `${p.source}: ${fromScenarios}` : 'Not rated'}</option>
          {SECURITY_LEVELS.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
      </div>
      {p.level && (
        <div class="field">
          <label for={`${p.id}-note`}>Why you chose this level yourself</label>
          <TextArea
            id={`${p.id}-note`}
            rows={2}
            value={p.note ?? ''}
            aria-describedby={`${p.id}-note-hint`}
            placeholder="e.g. two critical vulnerabilities are not part of any attack scenario"
            onInput={(e) => p.onNote(e.currentTarget.value)}
          />
          <p class={p.status.unexplained ? 'warning' : 'hint'} id={`${p.id}-note-hint`}>
            {p.status.unexplained
              ? `Explain it: until then, the report says ${fromScenarios}.`
              : 'Printed in the report, next to the level.'}
          </p>
        </div>
      )}
    </>
  );
}
