import { describe, expect, it } from 'vitest';
import { type Finding, newFinding } from '../findings/model';
import {
  categoryIn,
  entryFromFinding,
  entrySeverity,
  entryTexts,
  findClientData,
  findingContent,
  type LibraryEntry,
  mergeMessage,
  newEntry,
  sameTitle,
  searchEntries,
  sortEntries,
  updatedEntry,
} from './model';
import { starterEntries } from './starter';

const entry = (patch: Partial<LibraryEntry>): LibraryEntry => ({ ...newEntry('e1', 1), ...patch });

const full: Finding = {
  ...newFinding('f1', 'p1', 5, 1, 'NET'),
  ref: 'VLN.05a',
  title: ' SMB signing ',
  assets: ['SECRET-asset'],
  description: 'Desc',
  impact: 'Impact',
  steps: ['One'],
  references: ['CWE-1'],
  evidenceCaption: 'SECRET-caption',
  status: 'validated',
  cvss: { AV: 'N', AC: 'L', PR: 'N', UI: 'N', S: 'U', C: 'H', I: 'H', A: 'H' },
  cvssEnv: { CR: 'L' },
  severityOverride: { severity: 'Low', justification: 'SECRET-reason' },
  retest: { result: 'fixed', date: '2026-01-01', note: 'SECRET-retest' },
  notes: 'SECRET-notes',
};
const options = { id: 'e1', now: 9, language: 'en' as const };

describe('entryFromFinding', () => {
  it('copies the generic write-up and nothing else', () => {
    const e = entryFromFinding(full, {
      ...options,
      recommendation: { title: 'Fix', description: 'How', findingIds: ['f1'] } as never,
    });
    expect(e).toEqual({
      id: 'e1',
      title: 'SMB signing',
      category: 'NET',
      description: 'Desc',
      impact: 'Impact',
      steps: ['One'],
      references: ['CWE-1'],
      cvss: full.cvss,
      cvssRated: true,
      language: 'en',
      recommendation: { title: 'Fix', description: 'How' },
      createdAt: 9,
      updatedAt: 9,
    });
    expect(JSON.stringify(e)).not.toMatch(/SECRET|VLN|p1|f1/);
    expect(entrySeverity(e)).toBe('Critical'); // the CVSS, not the override
  });

  it("leaves out an audit's own category", () => {
    expect(entryFromFinding({ ...full, category: 'ACME' }, options)).not.toHaveProperty('category');
  });
});

describe('findingContent', () => {
  it('is always a draft, with its own copy of the lists', () => {
    const e = entryFromFinding(full, options);
    const c = findingContent(e);
    expect(c.status).toBe('draft');
    c.steps.push('x');
    expect(e.steps).toEqual(['One']);
  });
  it('stays not rated when the entry is', () => {
    expect(findingContent(entry({})).cvssRated).toBe(false);
    expect(entrySeverity(entry({}))).toBe('NotRated');
  });
  it('uses a category only if the audit has it', () => {
    expect(categoryIn({ category: 'NET' }, undefined)).toBe('NET');
    expect(categoryIn({ category: 'CLOUD' }, undefined)).toBeUndefined();
    expect(categoryIn({ category: 'CLOUD' }, [{ code: 'CLOUD', name: 'C' }])).toBe('CLOUD');
    expect(categoryIn({}, undefined)).toBeUndefined();
  });
});

describe('updatedEntry', () => {
  it('keeps the id, creation date and what the new version lacks', () => {
    const old = entry({
      category: 'NET',
      cvss: full.cvss,
      cvssRated: true,
      recommendation: { title: 'R', description: '' },
    });
    const next = entry({ id: 'e2', title: 'New', createdAt: 5, updatedAt: 5 });
    expect(updatedEntry(old, next)).toEqual({ ...old, title: 'New', updatedAt: 5 });
  });
});

describe('search and sort', () => {
  const list = [
    entry({ id: 'a', title: 'Élévation de privilèges', category: 'WIN' }),
    entry({ id: 'b', title: 'SQL injection', category: 'WEB', description: 'Database query' }),
    entry({ id: 'c', title: '' }),
    entry({ id: 'd', title: 'elevation 2' }),
  ];
  const ids = (l: LibraryEntry[]) => l.map((e) => e.id);
  it.each([
    ['', ['a', 'b', 'c', 'd']],
    ['ELEVATION', ['a', 'd']],
    ['élévation privilege', ['a']],
    ['database sql', ['b']],
    ['web', ['b']],
    ['applications websites', ['b']],
    ['nothing', []],
  ])('finds %j', (text, expected) => {
    expect(ids(searchEntries(list, text))).toEqual(expected);
  });
  it('sorts by title without accents, untitled last', () => {
    expect(ids(sortEntries(list))).toEqual(['d', 'a', 'b', 'c']);
  });
  it('compares titles', () => {
    expect(sameTitle(' Été ', 'ete')).toBe(true);
    expect(sameTitle('', ' ')).toBe(false);
  });
});

describe('findClientData', () => {
  const find = (
    text: string,
    assets: string[] = [],
    audit?: Parameters<typeof findClientData>[2],
  ) => findClientData([text], assets, audit).map((h) => `${h.kind}: ${h.text}`);

  it('finds assets and their host names', () => {
    const assets = ['https://shop.acme.com/login', 'DC01.acme.lan (10.0.0.4)', 'SRV-FILE2'];
    expect(find('Go to shop.ACME.com now', assets)).toEqual(['Asset: shop.acme.com']);
    expect(find('On dc01, run it', assets)).toEqual(['Asset: DC01']);
    expect(find('the acme.lan domain', assets)[0]).toBe('Asset: acme.lan');
    expect(find('copy from srv-file2.', assets)).toEqual(['Asset: SRV-FILE2']);
    expect(find('A shopping list, dc011', assets)).toEqual([]);
  });

  it('finds the client, its short name, the product and the audit name', () => {
    const audit = { name: 'Globex 2026', mission: { client: 'Acme Corp.', product: 'Portal X' } };
    expect(find('Seen at ACME.', [], audit)).toEqual(['Client: Acme']);
    expect(find('Portal X of globex', [], audit)).toEqual([
      'Product: Portal X',
      'Audit name: Globex',
    ]);
    expect(find('An acmeology', [], audit)).toEqual([]);
    expect(find('text', [], { name: '', mission: { client: '', product: '' } })).toEqual([]);
  });

  it('finds addresses and internal host names', () => {
    expect(find('From 192.168.1.20, 10.0.0.1. and 300.1.1.1')).toEqual([
      'IP address: 192.168.1.20',
      'IP address: 10.0.0.1',
    ]);
    expect(find('ping fe80::1 or 2001:db8:0:0:0:0:0:1')).toEqual([
      'IP address: fe80::1',
      'IP address: 2001:db8:0:0:0:0:0:1',
    ]);
    expect(find('mail j.doe@example.com')).toEqual(['E-mail address: j.doe@example.com']);
    expect(find('open files.example.local')).toEqual(['Internal host name: files.example.local']);
    expect(find('at 12:30:05, 00:1a:2b:3c:4d:5e, std::vector, TLS 1.0, 6.1.7601')).toEqual([]);
  });
});

it('describes a merge', () => {
  expect(mergeMessage({ added: 1, updated: 0, unchanged: 0 })).toBe('1 library entry added.');
  expect(mergeMessage({ added: 0, updated: 2, unchanged: 3 })).toBe(
    '0 library entries added, 2 updated, 3 already up to date.',
  );
});

describe('starter entries', () => {
  it('are complete, unique and free of client data', () => {
    const list = starterEntries();
    expect(list).toHaveLength(12);
    expect(new Set(list.map((e) => e.id)).size).toBe(12);
    for (const e of list) {
      expect(e.steps.length && e.references.length && e.impact && e.description).toBeTruthy();
      expect(e.recommendation?.title && e.recommendation.description).toBeTruthy();
      expect(categoryIn(e, undefined)).toBe(e.category);
      expect(findClientData(entryTexts(e), [])).toEqual([]);
    }
  });
  it('have the expected severities', () => {
    expect(Object.fromEntries(starterEntries().map((e) => [e.id, entrySeverity(e)]))).toEqual({
      'starter-smb-signing': 'High',
      'starter-llmnr-nbtns': 'Medium',
      'starter-kerberoasting': 'High',
      'starter-adcs-esc1': 'High',
      'starter-default-credentials': 'Critical',
      'starter-missing-mfa': 'High',
      'starter-outdated-tls': 'Medium',
      'starter-sql-injection': 'Critical',
      'starter-stored-xss': 'Medium',
      'starter-idor': 'Medium',
      'starter-unpatched-service': 'Critical',
      'starter-local-admin-rights': 'High',
    });
  });
});
