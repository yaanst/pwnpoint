import { describe, expect, it } from 'vitest';
import { exportLibrary, LIBRARY_FORMAT, LIBRARY_VERSION, parseLibraryFile } from './file';
import { starterEntries } from './starter';

const file = (entries: unknown, extra: object = {}) =>
  JSON.stringify({ format: LIBRARY_FORMAT, version: LIBRARY_VERSION, entries, ...extra });
const one = () => ({ ...starterEntries()[0] }) as Record<string, unknown>;

describe('library file', () => {
  it('reads back what it writes', () => {
    const entries = starterEntries();
    expect(parseLibraryFile(exportLibrary(entries))).toEqual({ ok: true, entries });
  });

  it('drops unknown fields', () => {
    const e = {
      ...one(),
      assets: ['x'],
      notes: 'y',
      recommendation: { title: 'T', description: 'D', z: 1 },
    };
    const r = parseLibraryFile(file([e]));
    expect(r.ok && r.entries[0]).toEqual({
      ...one(),
      recommendation: { title: 'T', description: 'D' },
    });
  });

  it.each([
    ['not json', '{', /not valid JSON/],
    ['another format', '{"format":"x"}', /not a PwnPoint library file/],
    ['a newer version', file([], { version: 2 }), /newer version/],
    ['no entries', file(undefined), /Library must be a list/],
    ['an empty library', file([]), /no library entry/],
    ['too many entries', file(Array(5001).fill(0)), /at most 5,000 items/],
    ['a bad id', file([{ ...one(), id: '../x' }]), /Library entry 1 has an invalid id/],
    ['the same id twice', file([one(), one()]), /Library entry 2 uses an id that appears twice/],
    [
      'a title that is not text',
      file([{ ...one(), title: 3 }]),
      /Library entry 1 title must be text/,
    ],
    ['a long title', file([{ ...one(), title: 'x'.repeat(1001) }]), /at most 1,000 characters/],
    ['a bad metric', file([{ ...one(), cvss: { AV: 'Z' } }]), /CVSS AV must be one of/],
    ['a bad language', file([{ ...one(), language: 'de' }]), /language must be one of: en, fr/],
    ['a bad category', file([{ ...one(), category: 'x y' }]), /invalid category code/],
    [
      'a bad recommendation',
      file([{ ...one(), recommendation: 'x' }]),
      /recommendation is malformed/,
    ],
    ['a missing date', file([{ ...one(), updatedAt: undefined }]), /invalid date/],
  ])('refuses %s', (_name, text, message) => {
    const r = parseLibraryFile(text);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join('\n')).toMatch(message);
  });
});
