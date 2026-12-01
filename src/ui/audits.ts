import { useEffect, useState } from 'preact/hooks';
import type { Project } from '../findings/model';
import { whenSaved } from '../findings/pendingSaves';
import { listProjects } from '../findings/repository';
import type { Vault } from '../storage/vault';
import { rememberedProject, rememberProject } from './currentProject';

/**
 * The audits (projects) and the current one, shared by the header's audit switcher and every
 * page. One small store instead of a picker per page.
 */
export interface AuditState {
  /** Null while loading. */
  projects: Project[] | null;
  currentId: string | null;
  /** Last result of an audit action (file saved, file opened…), shown under the header. */
  message: string;
}

let state: AuditState = { projects: null, currentId: rememberedProject(), message: '' };
let loadedFor: Vault | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<AuditState>): void {
  state = { ...state, ...patch };
  if (state.currentId) rememberProject(state.currentId);
  for (const l of listeners) l();
}

/** The current audit: the one chosen, else the first. */
export function currentAudit(s: AuditState = state): Project | null {
  return s.projects?.find((p) => p.id === s.currentId) ?? s.projects?.[0] ?? null;
}

/** (Re)loads the list from the vault. `select` makes that audit current (e.g. just imported). */
export async function refreshAudits(vault: Vault, select?: string): Promise<void> {
  loadedFor = vault;
  const projects = await listProjects(vault);
  const wanted = select ?? state.currentId;
  const currentId = projects.some((p) => p.id === wanted) ? wanted : (projects[0]?.id ?? null);
  set({ projects, currentId });
}

export function selectAudit(id: string): void {
  if (id !== state.currentId) set({ currentId: id, message: '' });
}

/** Puts a changed or new audit in the list (rename, categories, report details). */
export function upsertAudit(p: Project): void {
  const list = state.projects ?? [];
  set({
    projects: list.some((x) => x.id === p.id)
      ? list.map((x) => (x.id === p.id ? p : x))
      : [...list, p],
  });
}

export function setAuditMessage(message: string): void {
  set({ message });
}

/**
 * Subscribes a component to the store. Each page reloads the list when it opens (after pending
 * saves), so counters and names changed elsewhere are fresh.
 */
export function useAudits(vault: Vault): AuditState & { project: Project | null } {
  const [, tick] = useState(0);
  useEffect(() => {
    const l = () => tick((n) => n + 1);
    listeners.add(l);
    void whenSaved().then(() => refreshAudits(vault));
    return () => {
      listeners.delete(l);
    };
  }, [vault]);
  const s = loadedFor === vault && state.projects ? state : { ...state, projects: null };
  return { ...s, project: currentAudit(s) };
}

/** Tests only. */
export function resetAudits(): void {
  state = { projects: null, currentId: null, message: '' };
  loadedFor = null;
  listeners.clear();
}
