import { describe, expect, it } from 'vitest';
import { newRecommendation, recommendationRef, sortForPlan } from '../recommendations/model';
import { newScenario, scenarioRef } from '../scenarios/model';
import { duplicateOf, findingRef, newFinding, sortForReport } from './model';
import { cleanRef, compareRefs, refNumber } from './refs';

describe('kept references', () => {
  it('cleans references from a file', () => {
    expect(cleanRef('  VLN.05a \n')).toBe('VLN.05a');
    expect(cleanRef('REC\t01')).toBe('REC 01');
    expect(cleanRef('x'.repeat(40))).toHaveLength(32);
    expect(cleanRef('   ')).toBe('');
  });

  it('reads the number in a reference', () => {
    expect(['VLN.05a', 'REC01', 'REC.ACC.03', 'SCN.12', 'X', 'V-0'].map(refNumber)).toEqual([
      5,
      1,
      3,
      12,
      null,
      null,
    ]);
  });

  it('orders references as people read them', () => {
    expect(['VLN.10', 'VLN.05b', 'VLN.2', 'VLN.05a'].sort(compareRefs)).toEqual([
      'VLN.2',
      'VLN.05a',
      'VLN.05b',
      'VLN.10',
    ]);
  });

  it('shows the kept reference instead of the built one', () => {
    const f = { ...newFinding('f', 'p', 5, 0), category: 'NET', ref: 'VLN.05a' };
    expect(findingRef(f)).toBe('VLN.05a');
    expect(findingRef({ ...f, ref: undefined as never })).toBe('VLN.NET.05');
    expect(recommendationRef({ ...newRecommendation('r', 'p', 1, 0), ref: 'REC01' })).toBe('REC01');
    expect(scenarioRef({ ...newScenario('s', 'p', 1, 0), ref: 'SCN.01' })).toBe('SCN.01');
    expect(scenarioRef(newScenario('s', 'p', 3, 0))).toBe('SCN.03');
  });

  it('breaks ties on the same number with the reference', () => {
    const f = (id: string, ref: string) => ({ ...newFinding(id, 'p', 5, 0), ref });
    expect(sortForReport([f('b', 'VLN.05b'), f('a', 'VLN.05a')]).map(findingRef)).toEqual([
      'VLN.05a',
      'VLN.05b',
    ]);
    const r = (id: string, ref: string) => ({ ...newRecommendation(id, 'p', 1, 0), ref });
    expect(sortForPlan([r('b', 'REC1b'), r('a', 'REC1a')]).map(recommendationRef)).toEqual([
      'REC1a',
      'REC1b',
    ]);
  });

  it('a duplicate gets its own number, not the kept reference', () => {
    const copy = duplicateOf({ ...newFinding('f', 'p', 5, 0), ref: 'VLN.05a' }, 'g', 26, 1);
    expect(copy).not.toHaveProperty('ref');
    expect(findingRef(copy)).toBe('VLN.26');
  });
});
