import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import { buildMissionFile, openMissionFile } from '../backup/mission';
import { collectMission, restoreMission } from '../backup/repository';
import { fakeReencode } from '../backup/testing';
import { validateMission } from '../backup/validate';
import { createProject, getFinding, listFindings } from '../findings/repository';
import {
  createRecommendation,
  listRecommendations,
  saveRecommendation,
} from '../recommendations/repository';
import { Vault } from '../storage/vault';
import type { LibraryEntry } from './model';
import {
  createEntry,
  createFromLibrary,
  deleteEntry,
  getEntry,
  listEntries,
  mergeEntries,
  saveEntry,
} from './repository';
import { starterEntries } from './starter';

let n = 0;
const freshName = () => `library-test-${++n}`;
async function readyVault(name = freshName(), passphrase: string | null = 'passphrase') {
  const vault = await Vault.open({ name, iterations: 1_000 });
  await vault.setup(passphrase);
  return vault;
}
const starter = (id: string): LibraryEntry => {
  const e = starterEntries().find((x) => x.id === `starter-${id}`);
  if (!e) throw new Error(id);
  return e;
};

describe('library repository', () => {
  it('creates, saves, lists and deletes entries', async () => {
    const vault = await readyVault();
    const e = await createEntry(vault, 1);
    await saveEntry(vault, { ...e, title: 'T' }, 5);
    expect(await getEntry(vault, e.id)).toMatchObject({ title: 'T', createdAt: 1, updatedAt: 5 });
    await deleteEntry(vault, e.id);
    expect(await listEntries(vault)).toEqual([]);
  });

  it('is sealed, and follows encryption off, on and a new passphrase', async () => {
    const name = freshName();
    const vault = await readyVault(name);
    await mergeEntries(vault, [starter('idor')]);
    const stored = async () => {
      const db = await openDB(name);
      const text = JSON.stringify(await db.getAll('library'));
      db.close();
      return text;
    };
    expect(await stored()).not.toContain('IDOR');
    await vault.changePassphrase('passphrase', 'another one');
    await vault.disableEncryption();
    expect(await stored()).toContain('IDOR');
    await vault.enableEncryption('third');
    expect(await stored()).not.toContain('IDOR');
    vault.lock();
    await expect(listEntries(vault)).rejects.toThrow(/locked/);
    await vault.unlock('third');
    expect(await listEntries(vault)).toEqual([starter('idor')]);
  });

  it('merges by id: the most recent version wins', async () => {
    const vault = await readyVault();
    const e = starter('idor');
    expect(await mergeEntries(vault, [e])).toEqual({ added: 1, updated: 0, unchanged: 0 });
    const edited = await saveEntry(vault, { ...e, title: 'Mine' });
    expect(await mergeEntries(vault, [e])).toEqual({ added: 0, updated: 0, unchanged: 1 });
    const newer = { ...e, title: 'Theirs', updatedAt: edited.updatedAt + 1 };
    expect(await mergeEntries(vault, [newer])).toEqual({ added: 0, updated: 1, unchanged: 0 });
    expect(await listEntries(vault)).toEqual([newer]);
  });
});

describe('createFromLibrary', () => {
  it('creates numbered drafts and links recommendations without duplicates', async () => {
    const vault = await readyVault();
    const p = await createProject(vault, 'A');
    const existing = await createRecommendation(vault, p.id);
    await saveRecommendation(vault, {
      ...existing,
      title: 'DISABLE LLMNR and NBT-NS',
      description: 'mine',
    });
    const twin = { ...starter('smb-signing'), id: 'twin', category: 'CLOUD' };
    const ids = await createFromLibrary(
      vault,
      p.id,
      [starter('smb-signing'), starter('llmnr-nbtns'), twin],
      { withRecommendations: true },
    );
    const created = await Promise.all(ids.map((id) => getFinding(vault, id)));
    expect(created.map((f) => [f?.category, f?.number, f?.status, f?.assets])).toEqual([
      ['NET', 1, 'draft', []],
      ['NET', 2, 'draft', []],
      [undefined, 1, 'draft', []], // the audit does not have this category
    ]);
    expect(created[0]).toMatchObject({ title: 'SMB signing not required', cvssRated: true });
    const recs = await listRecommendations(vault, p.id);
    expect(recs).toHaveLength(2);
    const byId = new Map(recs.map((r) => [r.id, r]));
    expect(byId.get(existing.id)).toMatchObject({ description: 'mine', findingIds: [ids[1]] });
    byId.delete(existing.id);
    expect([...byId.values()][0]).toMatchObject({
      title: 'Require SMB signing on all Windows hosts',
      findingIds: [ids[0], ids[2]],
    });
  });

  it('leaves recommendations alone when not asked', async () => {
    const vault = await readyVault();
    const p = await createProject(vault, 'A');
    await createFromLibrary(vault, p.id, [starter('idor')], { withRecommendations: false });
    expect(await listFindings(vault, p.id)).toHaveLength(1);
    expect(await listRecommendations(vault, p.id)).toEqual([]);
  });
});

describe('library in backups', () => {
  const options = { conflict: 'replace' as const, theme: false, reencode: fakeReencode };
  const reopen = async (vault: Vault, scope: { projectId: string } | 'all') => {
    const file = await buildMissionFile(await collectMission(vault, scope), {
      passphrase: null,
      appVersion: 't',
    });
    const opened = openMissionFile(file);
    if (opened.status !== 'ok') throw new Error(JSON.stringify(opened));
    return { content: opened.content, text: new TextDecoder().decode(file) };
  };

  it('is in the full backup, never in one audit’s file', async () => {
    const vault = await readyVault();
    const p = await createProject(vault, 'A');
    await mergeEntries(vault, starterEntries());
    const single = await reopen(vault, { projectId: p.id });
    expect(single.content.library).toBeUndefined();
    expect(single.text).not.toMatch(/library|Kerberoast/);

    const { content } = await reopen(vault, 'all');
    const target = await readyVault();
    const mine = await saveEntry(target, { ...starter('idor'), title: 'Mine' });
    const result = await restoreMission(target, content, options);
    expect(result.library).toEqual({ added: 11, updated: 0, unchanged: 1 });
    expect(await getEntry(target, mine.id)).toEqual(mine);
    expect(await getEntry(target, 'starter-smb-signing')).toEqual(starter('smb-signing'));
  });

  it('works with a library and no audit', async () => {
    const vault = await readyVault();
    await expect(collectMission(vault, 'all')).rejects.toThrow(/nothing to save/);
    await mergeEntries(vault, [starter('idor')]);
    const { content } = await reopen(vault, 'all');
    const target = await readyVault();
    await restoreMission(target, content, options);
    expect(await listEntries(target)).toEqual([starter('idor')]);
  });

  it('is validated strictly, and ignored in a single audit’s file', () => {
    const data = {
      format: 'pwnpoint-mission',
      version: 9,
      scope: 'all',
      projects: [{ id: 'p', name: 'A', nextFindingNumber: 1, createdAt: 1 }],
      findings: [],
      evidence: [],
      scenarios: [],
      library: [{ ...starter('idor'), cvss: null }],
    };
    const bad = validateMission(data, new Map());
    expect(bad.ok ? [] : bad.errors.join()).toMatch(/Library entry 1/);
    const single = validateMission({ ...data, scope: 'project' }, new Map());
    expect(single.ok && single.content.library).toBeUndefined();
  });
});
