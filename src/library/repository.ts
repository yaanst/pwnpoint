import { createFinding, saveFinding } from '../findings/repository';
import type { Project } from '../findings/model';
import {
  createRecommendation,
  listRecommendations,
  saveRecommendation,
  setLinked,
} from '../recommendations/repository';
import type { Vault } from '../storage/vault';
import {
  categoryIn,
  findingContent,
  hasRecommendation,
  type LibraryEntry,
  type MergeResult,
  newEntry,
  sameTitle,
} from './model';

export type { MergeResult };

/** The library on top of the encrypted vault: one store shared by every audit. */

export const newEntryId = () => globalThis.crypto.randomUUID();

/** Writes an entry as it is, its own dates included. */
async function putEntry(vault: Vault, entry: LibraryEntry): Promise<LibraryEntry> {
  await vault.put('library', { id: entry.id, updatedAt: entry.updatedAt }, entry);
  return entry;
}

export const saveEntry = (vault: Vault, entry: LibraryEntry, now = Date.now()) =>
  putEntry(vault, { ...entry, updatedAt: now });

export const createEntry = (vault: Vault, now = Date.now()) =>
  putEntry(vault, newEntry(newEntryId(), now));

export const getEntry = (vault: Vault, id: string) => vault.get<LibraryEntry>('library', id);

export async function listEntries(vault: Vault): Promise<LibraryEntry[]> {
  return (await vault.list<LibraryEntry>('library')).map((r) => r.value);
}

export const deleteEntry = (vault: Vault, id: string) => vault.delete('library', id);

/** Adds entries from a file. For an id already here, the most recently changed version is kept. */
export async function mergeEntries(
  vault: Vault,
  entries: readonly LibraryEntry[],
): Promise<MergeResult> {
  const result: MergeResult = { added: 0, updated: 0, unchanged: 0 };
  for (const e of entries) {
    const here = await getEntry(vault, e.id);
    if (here && here.updatedAt >= e.updatedAt) {
      result.unchanged++;
      continue;
    }
    await putEntry(vault, e);
    if (here) result.updated++;
    else result.added++;
  }
  return result;
}

/**
 * Creates one draft vulnerability per entry in an audit and returns their ids. With
 * `withRecommendations`, each entry's recommendation is linked too: the audit's own one with the
 * same title when there is one, else a new one.
 */
export async function createFromLibrary(
  vault: Vault,
  projectId: string,
  entries: readonly LibraryEntry[],
  options: { withRecommendations: boolean; now?: number },
): Promise<string[]> {
  const now = options.now ?? Date.now();
  const project = await vault.get<Project>('projects', projectId);
  if (!project) throw new Error('This audit no longer exists.');
  const ids: string[] = [];
  for (const e of entries) {
    const f = await createFinding(vault, projectId, now, categoryIn(e, project.categories));
    await saveFinding(vault, { ...f, ...findingContent(e) }, now);
    ids.push(f.id);
    if (!options.withRecommendations || !hasRecommendation(e)) continue;
    const { title, description } = e.recommendation;
    const existing = (await listRecommendations(vault, projectId)).find((r) =>
      sameTitle(r.title, title),
    );
    if (existing) await setLinked(vault, existing, f.id, true);
    else {
      const r = await createRecommendation(vault, projectId, { findingIds: [f.id], now });
      await saveRecommendation(vault, { ...r, title, description }, now);
    }
  }
  return ids;
}
