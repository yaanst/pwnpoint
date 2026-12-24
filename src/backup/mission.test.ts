import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME } from '../slides/theme';
import { newScenario, findingStep, techniqueStep } from '../scenarios/model';
import { newFinding } from '../findings/model';
import { newRecommendation } from '../recommendations/model';
import { EMPTY_MISSION } from '../report/mission';
import { unzipStored, zip } from '../export/zip';
import { encryptWithPassphrase } from '../storage/crypto';
import { buildMissionFile, openMissionFile, type OpenedMission } from './mission';
import { TINY_PNG } from './testing';
import type { MissionContent } from './validate';

/** The first item, or a test failure. */
function first<T>(items: T[]): T {
  const item = items[0];
  if (item === undefined) throw new Error('Expected at least one item.');
  return item;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function sample(): MissionContent {
  const finding = {
    ...newFinding('f1', 'p1', 1, 1000),
    title: 'SQL injection',
    evidenceCaption: 'Burp history',
    scannerId: 'nessus:900001',
  };
  const scenario = {
    ...newScenario('s1', 'p1', 1, 1000),
    title: 'Domain takeover',
    steps: [findingStep('st1', 'f1'), { ...techniqueStep('st2'), technique: 'Kerberoasting' }],
  };
  return {
    scope: 'project',
    exportedAt: 0,
    appVersion: '',
    projects: [
      {
        project: {
          id: 'p1',
          name: 'ACME',
          nextFindingNumber: 2,
          nextScenarioNumber: 2,
          createdAt: 1,
        },
        findings: [finding],
        evidence: [
          {
            meta: {
              id: 'e1',
              findingId: 'f1',
              projectId: 'p1',
              caption: 'Login page',
              order: 0,
              width: 1,
              height: 1,
              byteLength: TINY_PNG.length,
              createdAt: 1,
            },
            bytes: TINY_PNG,
          },
        ],
        scenarios: [scenario],
        recommendations: [
          {
            ...newRecommendation('r1', 'p1', 1, 1000, 'ACC'),
            title: 'Use prepared statements',
            findingIds: ['f1'],
            priority: 3,
          },
        ],
      },
    ],
  };
}

const ok = (o: OpenedMission) => {
  if (o.status !== 'ok') throw new Error(`Expected ok, got ${JSON.stringify(o)}`);
  return o.content;
};
const errors = (o: OpenedMission) => (o.status === 'error' ? o.errors.join(' ') : o.status);

/** Rebuilds a plain file with `data.json` changed by `edit`. */
async function tampered(edit: (data: Record<string, unknown>) => void, images = true) {
  const files = unzipStored(
    await buildMissionFile(sample(), { passphrase: null, appVersion: 't' }),
  );
  const data = JSON.parse(dec.decode(files.get('data.json'))) as Record<string, unknown>;
  edit(data);
  files.set('data.json', enc.encode(JSON.stringify(data)));
  if (!images) files.delete('images/e1.png');
  return zip([...files].map(([name, d]) => ({ name, data: d })));
}

describe('mission file', () => {
  it('round-trips a plain file: readable manifest, data.json and PNG images', async () => {
    const file = await buildMissionFile(sample(), {
      passphrase: null,
      appVersion: '0.2.0',
      now: 5,
    });
    const files = unzipStored(file);
    expect([...files.keys()]).toEqual(['pwnpoint.json', 'data.json', 'images/e1.png']);
    expect(JSON.parse(dec.decode(files.get('pwnpoint.json')))).toEqual({
      format: 'pwnpoint-mission',
      version: 10,
      encrypted: false,
    });
    const content = ok(openMissionFile(file));
    expect(content.appVersion).toBe('0.2.0');
    expect(content.exportedAt).toBe(5);
    expect(content.projects[0]?.findings[0]?.title).toBe('SQL injection');
    expect(content.projects[0]?.findings[0]?.evidenceCaption).toBe('Burp history');
    expect(content.projects[0]?.findings[0]?.scannerId).toBe('nessus:900001');
    expect(content.projects[0]?.evidence[0]?.bytes).toEqual(TINY_PNG);
    expect(content.projects[0]?.scenarios[0]?.steps).toHaveLength(2);
  });

  it('keeps step titles, retest results, private notes and report options', async () => {
    const content = sample();
    const p = content.projects[0];
    if (!p) throw new Error('sample has a project');
    const [first] = p.findings;
    const [step] = p.scenarios[0]?.steps ?? [];
    if (!first || step?.kind !== 'finding') throw new Error('sample starts with a finding step');
    step.title = 'Read the customer table';
    first.retest = { result: 'partial', date: '2026-11-02', note: 'Still open on **web02**.' };
    first.notes = 'Ask the client about the WAF.';
    p.project.mission = {
      ...EMPTY_MISSION,
      language: 'fr',
      footerText: 'Secret',
      sectionAgendas: false,
      appendix: false,
    };
    const file = await buildMissionFile(content, { passphrase: null, appVersion: 't' });
    const back = ok(openMissionFile(file)).projects[0];
    expect(back?.scenarios[0]?.steps[0]?.title).toBe('Read the customer table');
    expect(back?.findings[0]?.retest).toEqual(first.retest);
    expect(back?.findings[0]?.notes).toBe('Ask the client about the WAF.');
    expect(back?.project.mission).toEqual(p.project.mission);
  });

  it('encrypts everything but the manifest, and needs the passphrase to open', async () => {
    const file = await buildMissionFile(sample(), {
      passphrase: 'correct horse battery',
      appVersion: 't',
    });
    const files = unzipStored(file);
    expect([...files.keys()]).toEqual(['pwnpoint.json', 'payload.bin']);
    const manifest = JSON.parse(dec.decode(files.get('pwnpoint.json'))) as {
      encrypted: boolean;
      kdf: unknown;
      cipher: { name: string };
    };
    expect(manifest.encrypted).toBe(true);
    expect(manifest.kdf).toMatchObject({ name: 'PBKDF2', hash: 'SHA-256', iterations: 600_000 });
    expect(manifest.cipher.name).toBe('AES-GCM');
    // No content in clear anywhere in the file.
    expect(dec.decode(file)).not.toContain('SQL injection');
    expect(dec.decode(file)).not.toContain('ACME');

    const opened = openMissionFile(file);
    if (opened.status !== 'needs-passphrase') throw new Error('expected a passphrase prompt');
    expect(errors(await opened.open('wrong passphrase!'))).toMatch(/Wrong passphrase/);
    expect(ok(await opened.open('correct horse battery')).projects[0]?.project.name).toBe('ACME');
  });

  it('refuses an encrypted file with weak or absurd KDF settings', async () => {
    const file = await buildMissionFile(sample(), {
      passphrase: 'correct horse battery',
      appVersion: 't',
      iterations: 1000,
    });
    expect(errors(openMissionFile(file))).toMatch(/encryption settings are invalid/);
  });

  it('refuses files that are not mission files', async () => {
    expect(errors(openMissionFile(enc.encode('hello')))).toMatch(/not a PwnPoint audit file/);
    expect(
      errors(openMissionFile(zip([{ name: 'pwnpoint.json', data: enc.encode('{}') }]))),
    ).toMatch(/not a PwnPoint audit file/);
    const newer = zip([
      { name: 'pwnpoint.json', data: enc.encode('{"format":"pwnpoint-mission","version":99}') },
    ]);
    expect(errors(openMissionFile(newer))).toMatch(/newer version/);
  });

  it('validates every record and reports readable errors', async () => {
    const bad = await tampered((d) => {
      const f = first(d.findings as Record<string, unknown>[]);
      f.title = 42;
      (f.cvss as Record<string, unknown>).AV = 'X';
      f.status = 'published';
    });
    const e = errors(openMissionFile(bad));
    expect(e).toContain('Vulnerability 1 title must be text');
    expect(e).toContain('Vulnerability 1 CVSS AV must be one of: N, A, L, P.');
    expect(e).toContain('Vulnerability 1 status must be one of: draft, validated.');
  });

  it('checks references between records and that every image is there', async () => {
    expect(errors(openMissionFile(await tampered(() => {}, false)))).toMatch(/Image 1 is missing/);
    const orphan = await tampered((d) => {
      first(d.findings as Record<string, unknown>[]).projectId = 'nope';
    });
    expect(errors(openMissionFile(orphan))).toMatch(/Vulnerability 1 belongs to no audit/);
    const dup = await tampered((d) => {
      first(d.scenarios as Record<string, unknown>[]).id = 'f1';
    });
    expect(errors(openMissionFile(dup))).toMatch(/appears twice/);
    const badId = await tampered((d) => {
      first(d.projects as Record<string, unknown>[]).id = '../../etc';
    });
    expect(errors(openMissionFile(badId))).toMatch(/invalid id/);
  });

  it('keeps references from an imported file, and refuses bad or repeated ones', async () => {
    const file = await tampered((d) => {
      first(d.findings as Record<string, unknown>[]).ref = 'VLN.05a';
      first(d.scenarios as Record<string, unknown>[]).ref = 'SCN.01';
    });
    const p = first(ok(openMissionFile(file)).projects);
    expect(first(p.findings).ref).toBe('VLN.05a');
    expect(first(p.scenarios).ref).toBe('SCN.01');
    const bad = await tampered((d) => {
      first(d.findings as Record<string, unknown>[]).ref = ' x\n';
    });
    expect(errors(openMissionFile(bad))).toMatch(/Vulnerability 1 reference must be short text/);
    const twice = await tampered((d) => {
      const f = first(d.findings as Record<string, unknown>[]);
      f.ref = 'VLN.05a';
      (d.findings as Record<string, unknown>[]).push({ ...f, id: 'f2', number: 2, ref: 'vln.05A' });
    });
    expect(errors(openMissionFile(twice))).toMatch(/reference vln\.05A, which appears twice/);
  });

  it('drops unknown fields and fixes counters that lag behind the numbers in use', async () => {
    const file = await tampered((d) => {
      const p = first(d.projects as Record<string, unknown>[]);
      p.nextFindingNumber = 1;
      p.__proto__evil = '<script>';
      first(d.findings as Record<string, unknown>[]).html = '<img onerror=alert(1)>';
    });
    const p = first(ok(openMissionFile(file)).projects);
    expect(p.project.nextFindingNumber).toBe(2);
    expect(Object.keys(p.project)).not.toContain('__proto__evil');
    expect(Object.keys(first(p.findings))).not.toContain('html');
  });

  it('keeps vulnerability categories and moves each category counter past its numbers', async () => {
    const file = await tampered((d) => {
      const p = first(d.projects as Record<string, unknown>[]);
      p.categories = [{ code: 'CLOUD', name: 'Cloud' }];
      p.categoryCounters = { NET: 2 };
      const f = first(d.findings as Record<string, unknown>[]);
      f.category = 'NET';
      f.number = 7;
      (d.findings as unknown[]).push({ ...f, id: 'f2', category: 'CLOUD', number: 3 });
    });
    const p = first(ok(openMissionFile(file)).projects);
    expect(p.project.categories).toEqual([{ code: 'CLOUD', name: 'Cloud' }]);
    expect(p.project.categoryCounters).toEqual({ NET: 8, CLOUD: 4 });
    expect(p.findings.map((f) => [f.category, f.number])).toEqual([
      ['NET', 7],
      ['CLOUD', 3],
    ]);
  });

  it('refuses unknown or malformed categories', async () => {
    const unknown = await tampered((d) => {
      first(d.findings as Record<string, unknown>[]).category = 'CLOUD';
    });
    expect(errors(openMissionFile(unknown))).toMatch(/category CLOUD, which its audit/);
    const malformed = await tampered((d) => {
      const p = first(d.projects as Record<string, unknown>[]);
      p.categories = [
        { code: 'net<script>', name: 'x' },
        { code: 'NET', name: 'Dup' },
      ];
      p.categoryCounters = { 'bad key': 1 };
      first(d.findings as Record<string, unknown>[]).category = 'n';
    });
    const text = errors(openMissionFile(malformed));
    expect(text).toMatch(/Audit 1 category 1 has an invalid category code/);
    expect(text).toMatch(/uses the code NET twice/);
    expect(text).toMatch(/category counter has an invalid category code/);
    expect(text).toMatch(/Vulnerability 1 has an invalid category code/);
  });

  it('still reads version 1 files, plain and encrypted', async () => {
    const files = unzipStored(
      await buildMissionFile(sample(), { passphrase: null, appVersion: 't' }),
    );
    const data = JSON.parse(dec.decode(files.get('data.json'))) as Record<string, unknown>;
    data.version = 1;
    const inner = [...files]
      .filter(([name]) => name !== 'pwnpoint.json')
      .map(([name, d]) => ({
        name,
        data: name === 'data.json' ? enc.encode(JSON.stringify(data)) : d,
      }));
    const manifest = (extra: object) =>
      enc.encode(JSON.stringify({ format: 'pwnpoint-mission', version: 1, ...extra }));

    const plain = zip([{ name: 'pwnpoint.json', data: manifest({ encrypted: false }) }, ...inner]);
    expect(first(ok(openMissionFile(plain)).projects).project.name).toBe('ACME');

    // As v0.2.0 wrote it: the ciphertext is bound to "pwnpoint-mission/1".
    const sealed = await encryptWithPassphrase(zip(inner), 'pass phrase', 'pwnpoint-mission/1');
    const encrypted = zip([
      {
        name: 'pwnpoint.json',
        data: manifest({
          encrypted: true,
          kdf: { ...sealed.kdf, salt: btoa(String.fromCharCode(...sealed.kdf.salt)) },
          cipher: { ...sealed.cipher, iv: btoa(String.fromCharCode(...sealed.cipher.iv)) },
        }),
      },
      { name: 'payload.bin', data: sealed.data },
    ]);
    const opened = openMissionFile(encrypted);
    if (opened.status !== 'needs-passphrase') throw new Error('expected a passphrase prompt');
    expect(first(ok(await opened.open('pass phrase')).projects).project.name).toBe('ACME');
  });

  it('keeps scenario ratings, converts 4-level ones from older files, refuses bad ones', async () => {
    const rated = await tampered((d) => {
      Object.assign(first(d.scenarios as Record<string, unknown>[]), {
        exploitability: 4,
        impact: 5,
        impactRationale: 'Domain admin',
      });
    });
    const s = first(first(ok(openMissionFile(rated)).projects).scenarios);
    expect(s).toMatchObject({ exploitability: 4, impact: 5, impactRationale: 'Domain admin' });
    expect(s.exploitabilityRationale).toBe('');

    const legacy = await tampered((d) => {
      d.version = 2;
      const sc = first(d.scenarios as Record<string, unknown>[]);
      delete sc.exploitabilityRationale;
      delete sc.impactRationale;
      Object.assign(sc, { impact: 'Critical', likelihood: 'Low' });
    });
    const old = first(first(ok(openMissionFile(legacy)).projects).scenarios);
    expect(old).toMatchObject({ exploitability: 2, impact: 5, impactRationale: '' });
    expect(Object.keys(old)).not.toContain('likelihood');

    const bad = await tampered((d) => {
      Object.assign(first(d.scenarios as Record<string, unknown>[]), { impact: 'High' });
    });
    expect(errors(openMissionFile(bad))).toMatch(/Scenario 1 impact must be a whole number from 1/);
  });

  it('keeps recommendations, repairs their counters and checks their links', async () => {
    const file = await tampered((d) => {
      const p = first(d.projects as Record<string, unknown>[]);
      p.recommendationCategories = [{ code: 'NET', name: 'Network' }];
      (d.recommendations as Record<string, unknown>[]).push({
        ...first(d.recommendations as Record<string, unknown>[]),
        id: 'r2',
        category: 'NET',
        number: 4,
      });
    });
    const p = first(ok(openMissionFile(file)).projects);
    expect(p.recommendations.map((r) => [r.category, r.number, r.findingIds])).toEqual([
      ['ACC', 1, ['f1']],
      ['NET', 4, ['f1']],
    ]);
    expect(p.project.recommendationCounters).toEqual({ ACC: 2, NET: 5 });
    expect(first(p.recommendations).priority).toBe(3);

    const bad = await tampered((d) => {
      Object.assign(first(d.recommendations as Record<string, unknown>[]), {
        findingIds: ['f1', 'nope'],
        category: 'NET',
        cost: 4,
      });
    });
    const text = errors(openMissionFile(bad));
    expect(text).toMatch(/Recommendation 1 cost must be 1, 2 or 3/);
    expect(text).toMatch(/category NET, which its audit does not have/);
    expect(text).toMatch(/linked to a vulnerability that is not in its audit/);
  });

  it('keeps mission details and refuses malformed ones', async () => {
    const details = {
      ...EMPTY_MISSION,
      client: 'ACME',
      product: 'Portal',
      from: '2026-10-12',
      to: '2026-10-16',
      auditors: ['A. Auditor'],
      strengths: ['MFA everywhere'],
      securityLevelReason: 'one major scenario was found',
      securityLevel: 'Unsatisfactory',
      securityLevelNote: 'easy to exploit',
      retestLevel: 'Pass',
      retestLevelNote: 'one flaw left',
    };
    const file = await tampered((d) => {
      first(d.projects as Record<string, unknown>[]).mission = { ...details, extra: 'dropped' };
    });
    expect(first(ok(openMissionFile(file)).projects).project.mission).toEqual(details);

    const bad = await tampered((d) => {
      first(d.projects as Record<string, unknown>[]).mission = {
        from: '12/10/2026',
        strengths: 'not a list',
      };
    });
    const text = errors(openMissionFile(bad));
    expect(text).toMatch(/Audit 1 details: first day must be a date/);
    expect(text).toMatch(/Audit 1 details: strength must be a list/);
  });

  it('reads files without recommendations (before version 4)', async () => {
    const file = await tampered((d) => {
      d.version = 3;
      delete d.recommendations;
    });
    expect(first(ok(openMissionFile(file)).projects).recommendations).toEqual([]);
  });

  it('keeps valid environmental metrics and refuses invalid ones', async () => {
    const good = await tampered((d) => {
      first(d.findings as Record<string, unknown>[]).cvssEnv = { CR: 'H', MAV: 'A' };
    });
    expect(first(first(ok(openMissionFile(good)).projects).findings).cvssEnv).toEqual({
      CR: 'H',
      MAV: 'A',
    });
    const bad = await tampered((d) => {
      first(d.findings as Record<string, unknown>[]).cvssEnv = { CR: 'X', MZ: 'A' };
    });
    expect(errors(openMissionFile(bad))).toContain(
      'Vulnerability 1 CVSS CR must be one of: H, M, L.',
    );
  });

  it('keeps whether the CVSS was set, and refuses anything but true or false', async () => {
    const set = await tampered((d) => {
      first(d.findings as Record<string, unknown>[]).cvssRated = true;
    });
    expect(first(first(ok(openMissionFile(set)).projects).findings).cvssRated).toBe(true);
    const older = await tampered(() => undefined); // files from 0.6 and earlier have no flag
    expect(first(first(ok(openMissionFile(older)).projects).findings).cvssRated).toBeUndefined();
    const bad = await tampered((d) => {
      first(d.findings as Record<string, unknown>[]).cvssRated = 'yes';
    });
    expect(errors(openMissionFile(bad))).toContain(
      'Vulnerability 1 CVSS set must be true or false.',
    );
  });

  it('refuses images that are not PNG', async () => {
    const files = unzipStored(
      await buildMissionFile(sample(), { passphrase: null, appVersion: 't' }),
    );
    files.set('images/e1.png', enc.encode('<svg onload="alert(1)"/>'));
    const file = zip([...files].map(([name, data]) => ({ name, data })));
    expect(errors(openMissionFile(file))).toMatch(/Image 1 is not a PNG/);
  });

  it('carries the slide theme of a full backup', async () => {
    const content = {
      ...sample(),
      scope: 'all' as const,
      theme: { ...DEFAULT_THEME, name: 'ACME' },
    };
    const file = await buildMissionFile(content, { passphrase: null, appVersion: 't' });
    const back = ok(openMissionFile(file));
    expect(back.scope).toBe('all');
    expect(back.theme?.name).toBe('ACME');
  });
});
