import { useState } from 'preact/hooks';
import { dismissOnboarding, onboardingDismissed } from './prefs';

/** First-run overview of the workflow. Hidden once dismissed; Settings can show it again. */
export function OnboardingTip() {
  const [hidden, setHidden] = useState(onboardingDismissed());
  if (hidden) return null;
  return (
    <aside class="tip" aria-label="How PwnPoint works">
      <details>
        <summary>
          <strong>How PwnPoint works:</strong> audit → vulnerabilities → scenarios → report. Save
          the audit file (<code>.pwnp</code>) often: browser storage is not a backup.
        </summary>
        <ol>
          <li>
            Create an audit from the menu next to PwnPoint, at the top. Switch audits from there
            too.
          </li>
          <li>
            Add findings: score them with CVSS 3.1, paste screenshots with Ctrl/Cmd+V (metadata is
            removed) and redact what the client should not see.
          </li>
          <li>Chain vulnerabilities into attack scenarios to show how an attacker gets in.</li>
          <li>Export slides as PowerPoint, PNG or Markdown.</li>
        </ol>
        <p class="muted">Everything stays on this computer. Nothing is sent anywhere.</p>
      </details>
      <button
        type="button"
        class="small"
        onClick={() => {
          dismissOnboarding();
          setHidden(true);
        }}
      >
        Hide
      </button>
    </aside>
  );
}
