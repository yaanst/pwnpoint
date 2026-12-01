import { crc32 } from '../evidence/png';

/**
 * ZIP reader for files the user imports (Excel workbooks): stored and deflated entries, inflated
 * by the browser's own DecompressionStream. The archive is untrusted: every offset is checked,
 * and limits on entries and inflated sizes stop ZIP bombs before they use the memory.
 */

export class UnzipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnzipError';
  }
}

export interface UnzipLimits {
  maxEntries: number;
  /** Largest inflated entry, in bytes. */
  maxEntryBytes: number;
  /** Largest total of the entries read, in bytes. */
  maxTotalBytes: number;
}

export const DEFAULT_UNZIP_LIMITS: UnzipLimits = {
  maxEntries: 5000,
  maxEntryBytes: 100 * 1024 * 1024,
  maxTotalBytes: 300 * 1024 * 1024,
};

interface Entry {
  name: string;
  method: number;
  crc: number;
  compressed: number;
  size: number;
  offset: number;
}

const fail = (why: string): never => {
  throw new UnzipError(why);
};

/** Lists the entries of the archive (central directory), without reading them. */
function entries(archive: Uint8Array, limits: UnzipLimits): Entry[] {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const u16 = (at: number) =>
    at >= 0 && at + 2 <= archive.length ? view.getUint16(at, true) : fail('Truncated archive.');
  const u32 = (at: number) =>
    at >= 0 && at + 4 <= archive.length ? view.getUint32(at, true) : fail('Truncated archive.');
  // The end record is in the last 22 bytes plus an optional comment of up to 65535 bytes.
  let end = -1;
  for (let at = archive.length - 22; at >= Math.max(0, archive.length - 22 - 0xffff); at--) {
    if (view.getUint32(at, true) === 0x06054b50) {
      end = at;
      break;
    }
  }
  if (end < 0) fail('This is not an Excel file (.xlsx), or it is damaged.');
  const count = u16(end + 10);
  if (count === 0xffff || u32(end + 16) === 0xffffffff) fail('ZIP64 archives are not supported.');
  if (count > limits.maxEntries) fail('The file contains too many parts.');
  let at = u32(end + 16);
  if (at + u32(end + 12) > end) fail('Bad central directory.');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const list: Entry[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < count; i++) {
    if (u32(at) !== 0x02014b50) fail('Bad central directory.');
    const flags = u16(at + 8);
    if (flags & 1) fail('Encrypted files are not supported. Remove the password in Excel first.');
    const nameLen = u16(at + 28);
    const skip = nameLen + u16(at + 30) + u16(at + 32);
    if (at + 46 + skip > end) fail('Bad central directory.');
    let name = '';
    try {
      name = decoder.decode(archive.subarray(at + 46, at + 46 + nameLen));
    } catch {
      fail('Bad part name in the file.');
    }
    if (seen.has(name)) fail('Duplicate part name in the file.');
    seen.add(name);
    list.push({
      name,
      method: u16(at + 10),
      crc: u32(at + 16),
      compressed: u32(at + 20),
      size: u32(at + 24),
      offset: u32(at + 42),
    });
    at += 46 + skip;
  }
  // Where each entry's data starts and that it fits in the archive.
  for (const e of list) {
    if (u32(e.offset) !== 0x04034b50) fail('Bad local file header.');
    const start = e.offset + 30 + u16(e.offset + 26) + u16(e.offset + 28);
    if (start + e.compressed > archive.length) fail('Truncated archive.');
    e.offset = start;
  }
  return list;
}

/** Inflates raw DEFLATE data, stopping as soon as it grows past `max` bytes. */
async function inflate(data: Uint8Array, max: number): Promise<Uint8Array> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > max) {
        await reader.cancel();
        fail('A part of the file is too large once uncompressed.');
      }
      chunks.push(value);
    }
  } catch (e) {
    if (e instanceof UnzipError) throw e;
    fail('A part of the file is damaged.');
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/**
 * Reads the entries `wanted` accepts (all by default). Entries are checked against their size
 * and CRC. Names are returned as stored: callers look them up, never write them to disk.
 */
export async function unzip(
  archive: Uint8Array,
  wanted: (name: string) => boolean = () => true,
  limits: UnzipLimits = DEFAULT_UNZIP_LIMITS,
): Promise<Map<string, Uint8Array>> {
  const files = new Map<string, Uint8Array>();
  let total = 0;
  for (const e of entries(archive, limits)) {
    if (!wanted(e.name)) continue;
    const raw = archive.subarray(e.offset, e.offset + e.compressed);
    const max = Math.min(limits.maxEntryBytes, limits.maxTotalBytes - total);
    let data: Uint8Array;
    if (e.method === 0) data = raw;
    else if (e.method === 8) data = await inflate(raw, max);
    else data = fail(`Unsupported compression in part ${e.name}.`);
    if (data.length > max) fail('A part of the file is too large once uncompressed.');
    if (data.length !== e.size || crc32(data) !== e.crc) fail(`Part ${e.name} is damaged.`);
    total += data.length;
    files.set(e.name, data);
  }
  return files;
}

/** The names of the entries, for tests and diagnostics. */
export function listEntries(archive: Uint8Array): string[] {
  return entries(archive, DEFAULT_UNZIP_LIMITS).map((e) => e.name);
}
