import { copyEvidence, deleteEvidenceOf } from '../evidence/repository';
import { unlinkFinding } from '../recommendations/repository';
import type { Vault } from '../storage/vault';
import { type Category, type CategoryKind, categoryProblem } from './categories';
import { rememberDeleted } from './deletions';
import {
  duplicateOf,
  type Finding,
  newFinding,
  nextNumberFor,
  type Project,
  withNumberTaken,
} from './model';

/**
 * Projects and findings on top of the encrypted vault. All content (names, titles, text) is
 * sealed; only ids, projectId and timestamps are stored in clear.
 */

const newId = () => globalThis.crypto.randomUUID();

export async function createProject(
  vault: Vault,
  name: string,
  now = Date.now(),
): Promise<Project> {
  const project: Project = { id: newId(), name: name.trim(), nextFindingNumber: 1, createdAt: now };
  await vault.put('projects', { id: project.id, updatedAt: now }, project);
  return project;
}

export async function listProjects(vault: Vault): Promise<Project[]> {
  return (await vault.list<Project>('projects')).map((r) => r.value);
}

export async function renameProject(
  vault: Vault,
  project: Project,
  name: string,
): Promise<Project> {
  // Re-read: the caller's copy may hold stale counters (findings or scenarios created since).
  const current = (await vault.get<Project>('projects', project.id)) ?? project;
  const renamed = { ...current, name: name.trim() };
  await vault.put('projects', { id: project.id }, renamed);
  return renamed;
}

async function getProject(vault: Vault, projectId: string): Promise<Project> {
  const project = await vault.get<Project>('projects', projectId);
  if (!project) throw new Error('This audit no longer exists.');
  return project;
}

/** Hands out the next number of a category (or of findings without one) and saves the counter. */
async function takeNumber(
  vault: Vault,
  projectId: string,
  category: string | undefined,
): Promise<number> {
  const project = await getProject(vault, projectId);
  const number = nextNumberFor(project, category);
  await vault.put('projects', { id: projectId }, withNumberTaken(project, category, number));
  return number;
}

export async function createFinding(
  vault: Vault,
  projectId: string,
  now = Date.now(),
  category?: string,
): Promise<Finding> {
  const number = await takeNumber(vault, projectId, category);
  const finding = newFinding(newId(), projectId, number, now, category);
  await saveFinding(vault, finding, now);
  return finding;
}

/**
 * The category and number a finding gets when moved to `category`: the next number of that
 * category. Moving back to `original` (what it had when the editor opened) gives its old number
 * back, since nothing else can have taken it. The caller saves the finding.
 */
export async function recategorize(
  vault: Vault,
  finding: Pick<Finding, 'projectId'>,
  category: string | undefined,
  original: Pick<Finding, 'number' | 'category' | 'ref'>,
): Promise<{ number: number; category?: string }> {
  // A reference kept from an imported file does not depend on the category: keep the number.
  const number =
    category === original.category || original.ref
      ? original.number
      : await takeNumber(vault, finding.projectId, category);
  return category ? { number, category } : { number };
}

const CATEGORY_FIELD = {
  finding: 'categories',
  recommendation: 'recommendationCategories',
} as const;

/** Adds one of the project's own categories. Throws with a message for the user. */
export async function addCategory(
  vault: Vault,
  projectId: string,
  category: Category,
  kind: CategoryKind = 'finding',
): Promise<Project> {
  const project = await getProject(vault, projectId);
  const field = CATEGORY_FIELD[kind];
  const code = category.code.trim().toUpperCase();
  const problem = categoryProblem(code, category.name, project[field], kind);
  if (problem) throw new Error(problem);
  const next = {
    ...project,
    [field]: [...(project[field] ?? []), { code, name: category.name.trim() }],
  };
  await vault.put('projects', { id: projectId }, next);
  return next;
}

/**
 * Removes one of the project's own categories, if nothing uses it. Its counter is kept, so
 * adding the code again later never hands out a number already used.
 */
export async function removeCategory(
  vault: Vault,
  projectId: string,
  code: string,
  kind: CategoryKind = 'finding',
): Promise<Project> {
  const project = await getProject(vault, projectId);
  const field = CATEGORY_FIELD[kind];
  const store = kind === 'finding' ? 'findings' : 'recommendations';
  const used = (await vault.list<{ category?: string }>(store, projectId)).some(
    (r) => r.value.category === code,
  );
  const what = kind === 'finding' ? 'Vulnerabilities' : 'Recommendations';
  if (used) throw new Error(`${what} use ${code}: move them to another category first.`);
  const next = { ...project, [field]: (project[field] ?? []).filter((c) => c.code !== code) };
  await vault.put('projects', { id: projectId }, next);
  return next;
}

export async function saveFinding(
  vault: Vault,
  finding: Finding,
  now = Date.now(),
): Promise<Finding> {
  const saved = { ...finding, updatedAt: now };
  await vault.put('findings', { id: saved.id, projectId: saved.projectId, updatedAt: now }, saved);
  return saved;
}

/** Findings saved before 0.5 carry a free-text `recommendation`: it is dropped on read. */
function current(f: Finding): Finding {
  if (!('recommendation' in f)) return f;
  const copy: Partial<Record<string, unknown>> & Finding = { ...f };
  delete copy.recommendation;
  return copy;
}

export async function getFinding(vault: Vault, id: string): Promise<Finding | undefined> {
  const f = await vault.get<Finding>('findings', id);
  return f && current(f);
}

export async function listFindings(vault: Vault, projectId?: string): Promise<Finding[]> {
  return (await vault.list<Finding>('findings', projectId)).map((r) => current(r.value));
}

export async function duplicateFinding(
  vault: Vault,
  finding: Finding,
  now = Date.now(),
): Promise<Finding> {
  const number = await takeNumber(vault, finding.projectId, finding.category);
  const copy = duplicateOf(finding, newId(), number, now);
  const saved = await saveFinding(vault, copy, now);
  await copyEvidence(vault, finding.id, saved);
  return saved;
}

/**
 * Deletes a finding, its evidence and its links from recommendations. Its number is not reused.
 * Scenario steps keep pointing at it and show it as missing.
 */
export async function deleteFinding(vault: Vault, id: string): Promise<void> {
  const finding = await getFinding(vault, id);
  if (finding) await unlinkFinding(vault, finding.projectId, id);
  await deleteEvidenceOf(vault, id);
  await vault.delete('findings', id);
  if (finding) await rememberDeleted(vault, finding.projectId, [id]);
}
