import { describe, expect, it } from 'vitest';
import { newFinding } from '../findings/model';
import { newRecommendation } from '../recommendations/model';
import { newScenario } from '../scenarios/model';
import { jumpTargets, searchTargets } from './jump';

const targets = jumpTargets({
  findings: [
    { ...newFinding('a', 'p', 1, 0), title: 'Élévation de privilèges', assets: ['srv-01.example'] },
    { ...newFinding('b', 'p', 2, 0, 'NET'), title: '' },
  ],
  scenarios: [{ ...newScenario('s', 'p', 1, 0), title: 'Take over srv-01' }],
  recommendations: [{ ...newRecommendation('r', 'p', 1, 0), title: 'Patch' }],
});
const refs = (q: string) => searchTargets(targets, q).map((t) => t.ref);

describe('jump', () => {
  it('finds records by reference, title without accents, or asset', () => {
    expect(refs('elevation')).toEqual(['VLN.01']);
    expect(refs('SRV-01')).toEqual(['VLN.01', 'SCN.01']);
    expect(refs('srv over')).toEqual(['SCN.01']);
    expect(refs('vln.net')).toEqual(['VLN.NET.02']);
    expect(refs('nothing')).toEqual([]);
    expect(refs(' ')).toHaveLength(4);
  });
  it('names what has no title, and links to its editor', () => {
    expect(targets.find((t) => t.ref === 'VLN.NET.02')).toMatchObject({
      title: 'Untitled vulnerability',
      href: '#/vulnerabilities/b',
    });
  });
});
