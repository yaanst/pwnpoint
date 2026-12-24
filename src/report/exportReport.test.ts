import { expect, it } from 'vitest';
import type { Project } from '../findings/model';
import { newScenario } from '../scenarios/model';
import { DEFAULT_THEME } from '../slides/theme';
import { reportMarkdown } from './exportReport';
import { EMPTY_MISSION } from './mission';

it('the Markdown report has the audit details and why the level was chosen, like the deck', () => {
  const project: Project = {
    id: 'p',
    name: 'ACME',
    nextFindingNumber: 1,
    createdAt: 0,
    mission: {
      ...EMPTY_MISSION,
      client: 'ACME',
      auditors: ['A. Martin', 'B. Lee'],
      scope: 'Portal\nand API',
      comments: 'Tests from the **guest** Wi-Fi.',
      securityLevel: 'Unsatisfactory',
      securityLevelNote: 'Exposed to the Internet.',
    },
  };
  const scenarios = [{ ...newScenario('s', 'p', 1, 0), exploitability: 3, impact: 2 } as const];
  const { text } = reportMarkdown(
    { theme: DEFAULT_THEME, findings: [], scenarios, recommendations: [], evidence: new Map() },
    project,
  );
  expect(text).toContain(
    '## Assessment modalities\n\n- **Auditors:** A. Martin, B. Lee\n- **Client:** ACME\n- **Scope:** Portal and API\n\nTests from the **guest** Wi-Fi.\n',
  );
  expect(text).toContain('**Unsatisfactory**');
  expect(text).toContain(
    'Set by the auditors (attack scenarios alone: Pass): Exposed to the Internet.',
  );
});
