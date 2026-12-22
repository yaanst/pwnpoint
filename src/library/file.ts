import { Checker, isObj, libraryEntries } from '../backup/validate';
import type { LibraryEntry } from './model';

/**
 * Library file: plain JSON, to share write-ups with a team. Read strictly: every entry is
 * rebuilt field by field, unknown fields are dropped, and one invalid entry refuses the file.
 */

export const LIBRARY_FORMAT = 'pwnpoint-library';
export const LIBRARY_VERSION = 1;
export const MAX_LIBRARY_BYTES = 20 * 1024 * 1024;

export function exportLibrary(entries: readonly LibraryEntry[], now = Date.now()): string {
  return JSON.stringify(
    { format: LIBRARY_FORMAT, version: LIBRARY_VERSION, exportedAt: now, entries },
    null,
    2,
  );
}

export type LibraryFileResult =
  { ok: true; entries: LibraryEntry[] } | { ok: false; errors: string[] };

export function parseLibraryFile(text: string): LibraryFileResult {
  const refuse = (...errors: string[]): LibraryFileResult => ({ ok: false, errors });
  if (text.length > MAX_LIBRARY_BYTES) return refuse('This file is larger than 20 MB.');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return refuse('This file is not valid JSON.');
  }
  if (!isObj(data) || data.format !== LIBRARY_FORMAT) {
    return refuse('This is not a PwnPoint library file.');
  }
  if (data.version !== LIBRARY_VERSION) {
    return refuse(
      'This library file was made by a newer version of PwnPoint. Update PwnPoint first.',
    );
  }
  const c = new Checker();
  const entries = libraryEntries(c, data.entries);
  if (!c.errors.length && !entries.length) c.fail('The file contains no library entry.');
  return c.errors.length ? refuse(...c.errors) : { ok: true, entries };
}
