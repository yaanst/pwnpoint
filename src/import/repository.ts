import type { Category } from '../findings/categories';
import { newFinding, type Project } from '../findings/model';
import { trackSave } from '../findings/pendingSaves';
import { createProject, listFindings, saveFinding } from '../findings/repository';
import { newRecommendation, type Recommendation } from '../recommendations/model';
import { listRecommendations, saveRecommendation } from '../recommendations/repository';
import { EMPTY_MISSION } from '../report/mission';
import { findingStep, newScenario, type Scenario } from '../scenarios/model';
import { listScenarios, newStepId, saveScenario } from '../scenarios/repository';
import type { Vault } from '../storage/vault';
import type { ImportPlan } from './build';

/** Writes an import plan into an audit: a new one, or an empty existing one. */

export type ImportTarget = { kind: 'new'; name: string } | { kind: 'existing'; projectId: string };

const newId = () => globalThis.crypto.randomUUID();

/** True when the audit has no finding, scenario or recommendation yet. */
export async function isEmptyAudit(vault: Vault, projectId: string): Promise<boolean> {
  const [f, s, r] = await Promise.all([
    listFindings(vault, projectId),
    listScenarios(vault, projectId),
    listRecommendations(vault, projectId),
  ]);
  return f.length + s.length + r.length === 0;
}

const maxNumber = (items: { number: number }[]) => Math.max(0, ...items.map((i) => i.number));

/**
 * Counters moved past every number imported, whatever the category: kept references (VLN.05a)
 * share one number space, so a finding added later never shows the same number as one imported.
 */
function counters(
  items: { number: number }[],
  codes: string[],
  next: number,
  perCategory: Record<string, number> = {},
): { next: number; perCategory: Record<string, number> } {
  const after = maxNumber(items) + 1;
  const out = { ...perCategory };
  for (const code of codes) out[code] = Math.max(out[code] ?? 1, after);
  return { next: Math.max(next, after), perCategory: out };
}

const addCategories = (have: Category[] = [], add: Category[]) => [
  ...have,
  ...add.filter((c) => !have.some((h) => h.code === c.code)),
];

export interface ImportResult {
  project: Project;
  findings: number;
  scenarios: number;
  recommendations: number;
}

export function writePlan(
  vault: Vault,
  plan: ImportPlan,
  target: ImportTarget,
  now = Date.now(),
): Promise<ImportResult> {
  return trackSave(write(vault, plan, target, now));
}

async function write(
  vault: Vault,
  plan: ImportPlan,
  target: ImportTarget,
  now: number,
): Promise<ImportResult> {
  let projectId: string;
  if (target.kind === 'new') {
    projectId = (await createProject(vault, target.name, now)).id;
  } else {
    projectId = target.projectId;
    if (!(await isEmptyAudit(vault, projectId))) {
      throw new Error('This audit already has content. Import into a new audit instead.');
    }
  }

  const findingId = new Map<string, string>();
  for (const f of plan.findings) {
    const id = newId();
    findingId.set(f.key, id);
    await saveFinding(
      vault,
      {
        ...newFinding(id, projectId, f.number, now, f.category),
        ...(f.ref ? { ref: f.ref } : {}),
        title: f.title,
        description: f.description,
        impact: f.impact,
        assets: f.assets,
        cvss: f.cvss,
        status: 'draft',
      },
      now,
    );
  }
  const ids = (keys: string[]) => keys.flatMap((k) => findingId.get(k) ?? []);

  for (const r of plan.recommendations) {
    const rec: Recommendation = {
      ...newRecommendation(newId(), projectId, r.number, now, r.category),
      ...(r.ref ? { ref: r.ref } : {}),
      title: r.title,
      description: r.description,
      findingIds: ids(r.findingKeys),
    };
    for (const key of ['complexity', 'workload', 'cost', 'priority'] as const) {
      const v = r[key];
      if (v) rec[key] = v;
    }
    await saveRecommendation(vault, rec, now);
  }

  for (const s of plan.scenarios) {
    const steps = ids(s.findingKeys).map((fid) => findingStep(newStepId(), fid));
    const scenario: Scenario = {
      ...newScenario(newId(), projectId, s.number, now),
      ...(s.ref ? { ref: s.ref } : {}),
      title: s.title,
      context: s.context,
      start: s.start,
      goal: s.goal,
      exploitabilityRationale: s.exploitabilityRationale,
      impactRationale: s.impactRationale,
      steps,
      ...(s.exploitability ? { exploitability: s.exploitability } : {}),
      ...(s.impact ? { impact: s.impact } : {}),
      ...(steps.length > 1 ? { stepsUnordered: true as const } : {}),
    };
    await saveScenario(vault, scenario, now);
  }

  // Re-read the project: categories, counters past every imported number, report details.
  const project = await vault.get<Project>('projects', projectId);
  if (!project) throw new Error('This audit no longer exists.');
  const codes = (items: { category?: string }[], cats: Category[]) => [
    ...new Set([...cats.map((c) => c.code), ...items.flatMap((i) => i.category ?? [])]),
  ];
  const f = counters(
    plan.findings,
    codes(plan.findings, plan.findingCategories),
    project.nextFindingNumber,
    project.categoryCounters,
  );
  const r = counters(
    plan.recommendations,
    codes(plan.recommendations, plan.recommendationCategories),
    project.nextRecommendationNumber ?? 1,
    project.recommendationCounters,
  );
  const updated: Project = {
    ...project,
    categories: addCategories(project.categories, plan.findingCategories),
    recommendationCategories: addCategories(
      project.recommendationCategories,
      plan.recommendationCategories,
    ),
    nextFindingNumber: f.next,
    categoryCounters: f.perCategory,
    nextRecommendationNumber: r.next,
    recommendationCounters: r.perCategory,
    nextScenarioNumber: Math.max(project.nextScenarioNumber ?? 1, maxNumber(plan.scenarios) + 1),
    ...(Object.keys(plan.mission).length
      ? { mission: { ...EMPTY_MISSION, ...project.mission, ...plan.mission } }
      : {}),
  };
  await vault.put('projects', { id: projectId }, updated);
  return {
    project: updated,
    findings: plan.findings.length,
    scenarios: plan.scenarios.length,
    recommendations: plan.recommendations.length,
  };
}
