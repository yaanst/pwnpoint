import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { findingRef, type Project } from '../findings/model';
import { createFinding, createProject, listFindings } from '../findings/repository';
import { recommendationRef } from '../recommendations/model';
import { listRecommendations } from '../recommendations/repository';
import { scenarioRef } from '../scenarios/model';
import { listScenarios } from '../scenarios/repository';
import { Vault } from '../storage/vault';
import { buildPlan } from './build';
import { suggestMapping } from './mapping';
import { isEmptyAudit, writePlan } from './repository';
import { buildXlsx, templateSheets } from './testing';
import { readXlsx } from './xlsx';

let n = 0;
async function readyVault() {
  const vault = await Vault.open({ name: `import-test-${++n}`, iterations: 1_000 });
  await vault.setup('passphrase');
  return vault;
}
const plan = async (keepRefs = true) => {
  const wb = await readXlsx(await buildXlsx(templateSheets()));
  return buildPlan(wb, { ...suggestMapping(wb), keepRefs });
};

describe('writePlan', () => {
  it('creates a new audit with everything linked, as drafts, with the report details', async () => {
    const vault = await readyVault();
    const result = await writePlan(vault, await plan(), { kind: 'new', name: 'Example' });
    const pid = result.project.id;
    const findings = await listFindings(vault, pid);
    const byId = new Map(findings.map((f) => [f.id, findingRef(f)]));
    expect(findings.map(findingRef).sort()).toEqual(['VLN.01', 'VLN.02', 'VLN.05a', 'VLN.05b']);
    expect(findings.every((f) => f.status === 'draft')).toBe(true);

    const scenarios = await listScenarios(vault, pid);
    const scn1 = scenarios.find((s) => scenarioRef(s) === 'SCN.01');
    expect(scn1?.steps.map((s) => byId.get(s.findingId ?? ''))).toEqual([
      'VLN.02',
      'VLN.05a',
      'VLN.05b',
    ]);
    expect(scn1?.stepsUnordered).toBe(true);
    expect(scenarios.find((s) => scenarioRef(s) === 'SCN.02')).not.toHaveProperty('stepsUnordered');

    const recs = await listRecommendations(vault, pid);
    const rec2 = recs.find((r) => recommendationRef(r) === 'REC02');
    expect(rec2?.findingIds.map((id) => byId.get(id)).sort()).toEqual(['VLN.05a', 'VLN.05b']);

    const project = (await vault.get<Project>('projects', pid)) as Project;
    expect(project.categories?.map((c) => c.code)).toEqual(['GOV', 'NS', 'IAM']);
    expect(project.mission?.leadAuditor).toBe('Alice Martin');
    expect(project.mission?.from).toBe('2026-12-01');
    // New items continue after the highest imported numbers.
    expect(project.categoryCounters?.IAM).toBe(6);
    expect(project.nextScenarioNumber).toBe(3);
    expect(findingRef(await createFinding(vault, pid))).toBe('VLN.06');
    expect(findingRef(await createFinding(vault, pid, Date.now(), 'IAM'))).toBe('VLN.IAM.06');
    vault.close();
  });

  it('fills an empty audit, and refuses one that already has content', async () => {
    const vault = await readyVault();
    const empty = await createProject(vault, 'Empty');
    expect(await isEmptyAudit(vault, empty.id)).toBe(true);
    await writePlan(vault, await plan(false), { kind: 'existing', projectId: empty.id });
    expect(await isEmptyAudit(vault, empty.id)).toBe(false);
    const project = (await vault.get<Project>('projects', empty.id)) as Project;
    expect(project.nextFindingNumber).toBe(5);
    await expect(
      writePlan(vault, await plan(), { kind: 'existing', projectId: empty.id }),
    ).rejects.toThrow('already has content');
    vault.close();
  });
});
