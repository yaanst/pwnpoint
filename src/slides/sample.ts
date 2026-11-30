import { type Finding, newFinding, type Project } from '../findings/model';
import { newRecommendation, type Recommendation } from '../recommendations/model';
import { EMPTY_MISSION } from '../report/mission';

/** Demo finding used to preview a theme in Settings. */
export const SAMPLE_FINDING: Finding = {
  ...newFinding('sample', 'sample', 3, 0),
  title: 'SQL injection in the customer portal search',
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
  mission: { ...EMPTY_MISSION, client: 'ACME', product: 'Customer portal' },
};

export const SAMPLE_RECOMMENDATIONS: Recommendation[] = [
  {
    ...newRecommendation('sample-rec', 'sample', 1, 0, 'HAR'),
    title: 'Use prepared statements',
    description: 'Bind every query parameter and apply least privilege to the database account.',
    priority: 3,
    findingIds: ['sample'],
  },
];
