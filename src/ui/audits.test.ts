import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '../findings/model';
import type { Vault } from '../storage/vault';
import { currentAudit, refreshAudits, resetAudits, selectAudit, upsertAudit } from './audits';

const project = (id: string, name = id): Project => ({
  id,
  name,
  nextFindingNumber: 1,
  createdAt: 0,
});
const fakeVault = (projects: Project[]) =>
  ({ list: vi.fn(async () => projects.map((value) => ({ value }))) }) as unknown as Vault;

describe('audits store', () => {
  beforeEach(() => resetAudits());

  it('falls back to the first audit when the remembered one is gone', async () => {
    selectAudit('gone');
    await refreshAudits(fakeVault([project('a'), project('b')]));
    expect(currentAudit()?.id).toBe('a');
  });

  it('selects an imported audit, and keeps the choice on refresh', async () => {
    const vault = fakeVault([project('a'), project('b')]);
    await refreshAudits(vault, 'b');
    expect(currentAudit()?.id).toBe('b');
    await refreshAudits(vault);
    expect(currentAudit()?.id).toBe('b');
  });

  it('updates a renamed audit and adds a new one', async () => {
    await refreshAudits(fakeVault([project('a')]));
    upsertAudit(project('a', 'Renamed'));
    upsertAudit(project('c'));
    selectAudit('c');
    expect(currentAudit()?.id).toBe('c');
    selectAudit('a');
    expect(currentAudit()?.name).toBe('Renamed');
  });
});
