import { describe, expect, it } from 'vitest';
import { type Finding, findingRef, newFinding, type Project } from '../findings/model';
import { newRecommendation, type Recommendation } from '../recommendations/model';
import { EMPTY_MISSION, type MissionDetails } from '../report/mission';
import { newScenario } from '../scenarios/model';
import { mergeAudits, nothingToMerge } from './merge';
import type { ProjectContent } from './validate';

const finding = (
  id: string,
  number: number,
  at: number,
  patch: Partial<Finding> = {},
): Finding => ({
  ...newFinding(id, 'p', number, 0),
  title: `Title ${id}`,
  updatedAt: at,
  ...patch,
});
const rec = (id: string, number: number, at: number, findingIds: string[]): Recommendation => ({
  ...newRecommendation(id, 'p', number, 0),
  updatedAt: at,
  findingIds,
});
const image = (id: string, findingId: string, at: number, order = 0, imageAt = 0) => ({
  meta: {
    id,
    findingId,
    projectId: 'p',
    caption: `${id}@${at}`,
    order,
    width: 1,
    height: 1,
    byteLength: 1,
    createdAt: 0,
    updatedAt: at,
    ...(imageAt ? { imageAt } : {}),
  },
  bytes: new Uint8Array([imageAt]),
});
const audit = (
  patch: Partial<ProjectContent> = {},
  project: Partial<Project> = {},
): ProjectContent => ({
  project: { id: 'p', name: 'ACME', nextFindingNumber: 5, createdAt: 0, ...project },
  findings: [],
  evidence: [],
  scenarios: [],
  recommendations: [],
  ...patch,
});
const titles = (c: ProjectContent) => c.findings.map((f) => f.title);

describe('mergeAudits', () => {
  it('changes nothing for the same content, whatever the empty fields', () => {
    const a = audit({ findings: [finding('a', 1, 10)] });
    const b = audit({ findings: [{ ...finding('a', 1, 99), notes: '', evidenceCaption: '' }] });
    const o = mergeAudits(a, b);
    expect(nothingToMerge(o)).toBe(true);
    expect(o.differences).toEqual([]);
    expect(o.content.findings[0]).toBe(a.findings[0]);
  });

  it('adds what only the file has and keeps what only this browser has', () => {
    const o = mergeAudits(
      audit({ findings: [finding('a', 1, 10)] }),
      audit({ findings: [finding('b', 2, 10)], scenarios: [newScenario('s', 'p', 1, 0)] }),
    );
    expect(titles(o.content)).toEqual(['Title a', 'Title b']);
    expect(o.added.map((r) => r.ref)).toEqual(['VLN.02', 'SCN.01']);
  });

  it('takes the most recent version, unless the auditor chooses the other', () => {
    const a = audit({ findings: [finding('a', 1, 10, { title: 'Mine', impact: 'x' })] });
    const b = audit({ findings: [finding('a', 1, 20, { title: 'Theirs' })] });
    const o = mergeAudits(a, b);
    expect(titles(o.content)).toEqual(['Theirs']);
    expect(o.differences).toMatchObject([
      { ref: 'VLN.01', fields: ['title', 'impact'], use: 'file' },
    ]);
    const chosen = mergeAudits(a, b, new Map([['a', 'local']]));
    expect(titles(chosen.content)).toEqual(['Mine']);
    // The choice holds when the other auditor merges the result back.
    const back = mergeAudits(b, chosen.content);
    expect(titles(back.content)).toEqual(['Mine']);
  });

  it('gives the file’s item a new reference when both used the same one, on both sides', () => {
    const a = audit({ findings: [finding('a', 5, 10)] }, { nextFindingNumber: 6 });
    const b = audit({ findings: [finding('b', 5, 10)] }, { nextFindingNumber: 6 });
    const o = mergeAudits(a, b);
    expect(o.content.findings.map(findingRef)).toEqual(['VLN.05', 'VLN.06']);
    expect(o.renumbered).toEqual([{ from: 'VLN.05', to: 'VLN.06', title: 'Title b' }]);
    expect(o.content.project.nextFindingNumber).toBe(7);
    const back = mergeAudits(b, o.content);
    expect(new Map(back.content.findings.map((f) => [f.id, findingRef(f)]))).toEqual(
      new Map([
        ['a', 'VLN.05'],
        ['b', 'VLN.06'],
      ]),
    );
  });

  it('drops a kept reference that would appear twice', () => {
    const a = audit({ findings: [finding('a', 1, 10, { ref: 'APP-1' })] });
    const b = audit({ findings: [finding('b', 2, 10, { ref: 'app-1' })] });
    expect(mergeAudits(a, b).content.findings.map(findingRef)).toEqual(['APP-1', 'VLN.05']);
  });

  it('does not bring back what was deleted, unless it changed since', () => {
    const gone = audit({}, { deleted: { a: 20 } });
    const old = audit({ findings: [finding('a', 1, 10)], evidence: [image('i', 'a', 5)] });
    // Deleted here, still in the file.
    expect(mergeAudits(gone, old).content).toMatchObject({ findings: [], evidence: [] });
    // Deleted in the file, still here.
    const o = mergeAudits(old, gone);
    expect(o.removed.map((r) => r.id)).toEqual(['a']);
    expect(o.content.project.deleted).toEqual({ a: 20 });
    // Changed after the deletion, or a screenshot added to it since.
    for (const later of [
      audit({ findings: [finding('a', 1, 30)] }),
      audit({ findings: [finding('a', 1, 10)], evidence: [image('i', 'a', 30)] }),
    ]) {
      expect(titles(mergeAudits(gone, later).content)).toEqual(['Title a']);
      const kept = mergeAudits(later, gone).content;
      expect(titles(kept)).toEqual(['Title a']);
      expect(kept.project.deleted).toBeUndefined();
    }
  });

  it('never replaces a redacted screenshot by an older version of it', () => {
    const f = [finding('a', 1, 10)];
    const redacted = audit({ findings: f, evidence: [image('i', 'a', 50, 0, 50)] });
    const before = audit({ findings: f, evidence: [image('i', 'a', 5), image('j', 'a', 5)] });
    expect(mergeAudits(redacted, before).content.evidence.map((e) => e.meta.caption)).toEqual([
      'i@50',
      'j@5',
    ]);
    const o = mergeAudits(before, redacted);
    expect(o.images).toEqual({ added: 0, updated: 1, removed: 0 });
    expect(o.content.evidence[0]?.bytes).toEqual(new Uint8Array([50]));
    expect(o.content.evidence.map((e) => e.meta.order)).toEqual([0, 1]);
  });

  it('takes the redacted pixels and the latest caption, each from its own side', () => {
    const f = [finding('a', 1, 10)];
    const redacted = audit({ findings: f, evidence: [image('i', 'a', 20, 0, 20)] });
    const captioned = audit({ findings: f, evidence: [image('i', 'a', 90)] });
    for (const o of [mergeAudits(redacted, captioned), mergeAudits(captioned, redacted)]) {
      const [e] = o.content.evidence;
      expect(e?.meta).toMatchObject({ caption: 'i@90', imageAt: 20 });
      expect(e?.bytes).toEqual(new Uint8Array([20]));
    }
  });

  it('says when both sides edited an image: only one redaction is kept', () => {
    const f = [finding('a', 1, 10)];
    const one = audit({ findings: f, evidence: [image('i', 'a', 20, 0, 20)] });
    const two = audit({ findings: f, evidence: [image('i', 'a', 30, 0, 30)] });
    expect(mergeAudits(one, two).checkImages).toEqual(['VLN.01']);
    expect(mergeAudits(one, one).checkImages).toEqual([]);
  });

  it('keeps the links to vulnerabilities only one side knows', () => {
    const a = audit({
      findings: [finding('a', 1, 10), finding('c', 3, 10)],
      recommendations: [rec('r', 1, 10, ['a', 'c'])],
    });
    const b = audit({
      findings: [finding('a', 1, 10), finding('b', 2, 10)],
      recommendations: [rec('r', 1, 20, ['a', 'b'])],
    });
    const links = (o: ReturnType<typeof mergeAudits>) =>
      [...(o.content.recommendations[0]?.findingIds ?? [])].sort();
    expect(links(mergeAudits(a, b))).toEqual(['a', 'b', 'c']);
    expect(links(mergeAudits(b, a))).toEqual(['a', 'b', 'c']);
    // A link removed on purpose stays removed: that side knew the vulnerability.
    const removed = audit({ findings: a.findings, recommendations: [rec('r', 1, 30, ['a'])] });
    expect(links(mergeAudits(a, removed))).toEqual(['a']);
  });

  it('fills empty details, joins lists and keeps the rest', () => {
    const a = audit({}, { mission: { ...EMPTY_MISSION, client: 'ACME', strengths: ['MFA'] } });
    const b = audit(
      {},
      {
        categories: [{ code: 'IOT', name: 'Devices' }],
        mission: {
          ...EMPTY_MISSION,
          client: 'Acme Inc',
          product: 'Portal',
          strengths: ['mfa', 'Logs'],
        },
      },
    );
    const o = mergeAudits(a, b);
    expect(o.content.project.mission).toMatchObject({
      client: 'ACME',
      product: 'Portal',
      strengths: ['MFA', 'Logs'],
    });
    expect(o.keptDetails).toEqual(['client']);
    expect(o.joinedLists).toEqual([{ name: 'Strengths', lines: ['Logs'] }]);
    expect(o.content.project.categories).toEqual([{ code: 'IOT', name: 'Devices' }]);
  });

  it('never pairs a chosen level with the explanation of the other side', () => {
    const own = (mission: Partial<MissionDetails>) =>
      audit({}, { mission: { ...EMPTY_MISSION, ...mission } });
    const file = own({ securityLevel: 'Pass', securityLevelNote: 'Isolated lab' });
    const o = mergeAudits(own({ securityLevel: 'Unsatisfactory' }), file);
    expect(o.content.project.mission).toMatchObject({ securityLevel: 'Unsatisfactory' });
    expect(o.content.project.mission?.securityLevelNote).toBeUndefined();
    expect(o.keptDetails).toEqual(['security level']);
    expect(mergeAudits(own({}), file).content.project.mission).toMatchObject({
      securityLevel: 'Pass',
      securityLevelNote: 'Isolated lab',
    });
  });
});
