import type { Vault } from '../storage/vault';
import type { Project } from './model';

/** The most deletions remembered per audit: the oldest go first. */
const MAX_DELETIONS = 5_000;

/**
 * Remembers that records of an audit were deleted (ids and dates only), so that merging a
 * colleague's older file does not bring them back.
 */
export async function rememberDeleted(
  vault: Vault,
  projectId: string,
  ids: string[],
  now = Date.now(),
): Promise<void> {
  const project = await vault.get<Project>('projects', projectId);
  if (!project || !ids.length) return;
  const all = Object.entries({
    ...project.deleted,
    ...Object.fromEntries(ids.map((id) => [id, now])),
  });
  const deleted = Object.fromEntries(
    all.length > MAX_DELETIONS ? all.sort((a, b) => b[1] - a[1]).slice(0, MAX_DELETIONS) : all,
  );
  await vault.put<Project>('projects', { id: projectId }, { ...project, deleted });
}
