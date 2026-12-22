import { type Finding, newFinding, type Project } from '../findings/model';
import { newRecommendation, type Recommendation } from '../recommendations/model';
import { buildReportDeck, type ReportDeck } from '../report/deck';
import { EMPTY_MISSION } from '../report/mission';
import { findingStep, newScenario, type Scenario, techniqueStep } from '../scenarios/model';
import type { SlideTheme } from './theme';
import type { Measure } from './wrap';

/** Demo vulnerability used to preview a template in Settings. */
export const SAMPLE_FINDING: Finding = {
  ...newFinding('sample', 'sample', 3, 0),
  title: 'SQL injection in the customer portal search',
  status: 'validated',
  assets: ['portal.example.com/search'],
  description:
    'The `q` parameter is concatenated into a SQL query. An **unauthenticated** attacker can read the whole database.',
  impact: '- Theft of customer personal data\n- Access to password hashes',
  cvss: { AV: 'N', AC: 'L', PR: 'N', UI: 'N', S: 'U', C: 'H', I: 'L', A: 'N' },
};

/** Demo project and recommendation for the theme preview. */
export const SAMPLE_PROJECT: Project = {
  id: 'sample',
  name: 'Sample',
  nextFindingNumber: 4,
  createdAt: 0,
  mission: {
    ...EMPTY_MISSION,
    client: 'ACME',
    product: 'Customer portal',
    strengths: ['MFA on every account', 'Good patch management'],
    weaknesses: ['Input validation'],
    securityLevelReason: 'customer data can be read from the Internet',
  },
};

export const SAMPLE_RECOMMENDATIONS: Recommendation[] = [
  {
    ...newRecommendation('sample-rec', 'sample', 1, 0, 'HAR'),
    title: 'Use prepared statements',
    description: 'Bind every query parameter and apply least privilege to the database account.',
    complexity: 1,
    workload: 1,
    cost: 1,
    priority: 3,
    findingIds: ['sample'],
  },
];

const SAMPLE_SCENARIO: Scenario = {
  ...newScenario('sample-scenario', 'sample', 1, 0),
  title: 'Theft of the customer database',
  start: 'Anonymous, on the Internet',
  goal: 'Customer database',
  context: 'The portal is open to the Internet and shares its database with the back office.',
  exploitability: 4,
  exploitabilityRationale: 'Public tools find and use it.',
  impact: 4,
  impactRationale: 'Personal data of every customer.',
  steps: [
    { ...techniqueStep('t1'), technique: 'Scan of the public forms', gains: 'A vulnerable field' },
    { ...findingStep('t2', 'sample'), gains: 'Read access to the database', chainBreaker: true },
  ],
};

/** A small report with made-up data, to show a template: `slidesOf(deck, kind)` picks slides. */
export function buildSampleDeck(theme: SlideTheme, measure: Measure): ReportDeck {
  return buildReportDeck(
    {
      project: SAMPLE_PROJECT,
      findings: [SAMPLE_FINDING],
      scenarios: [SAMPLE_SCENARIO],
      recommendations: SAMPLE_RECOMMENDATIONS,
    },
    theme,
    measure,
  );
}
