import { describe, expect, it } from 'vitest';
import { zip } from '../export/zip';
import { zipEntries } from './testing';
import { listEntries, unzip, UnzipError } from './unzip';

const text = (b: Uint8Array | undefined) => new TextDecoder().decode(b);

describe('unzip', () => {
  it('reads stored and deflated entries, and only the ones wanted', async () => {
    const big = 'hello '.repeat(1000);
    const archive = await zipEntries([
      { name: 'a.xml', data: big },
      { name: 'b.bin', data: 'stored', deflate: false },
      { name: 'c.png', data: 'skip me' },
    ]);
    expect(archive.length).toBeLessThan(big.length); // really deflated
    const files = await unzip(archive, (n) => n !== 'c.png');
    expect(text(files.get('a.xml'))).toBe(big);
    expect(text(files.get('b.bin'))).toBe('stored');
    expect(files.has('c.png')).toBe(false);
    expect(listEntries(archive)).toEqual(['a.xml', 'b.bin', 'c.png']);
  });

  it('reads archives written by PwnPoint itself', async () => {
    const archive = zip([{ name: 'x.txt', data: new TextEncoder().encode('x') }]);
    expect(text((await unzip(archive)).get('x.txt'))).toBe('x');
  });

  it('refuses damaged, encrypted and non-ZIP files', async () => {
    await expect(unzip(new TextEncoder().encode('not a zip at all'))).rejects.toThrow(
      'not an Excel file',
    );
    await expect(unzip(await zipEntries([{ name: 'a', data: 'abc', crc: 1 }]))).rejects.toThrow(
      'damaged',
    );
    await expect(unzip(await zipEntries([{ name: 'a', data: 'abc', size: 2 }]))).rejects.toThrow(
      UnzipError,
    );
    await expect(unzip(await zipEntries([{ name: 'a', data: 'abc', flags: 1 }]))).rejects.toThrow(
      'password',
    );
    const archive = await zipEntries([{ name: 'a', data: 'abc' }]);
    await expect(unzip(archive.subarray(0, archive.length - 30))).rejects.toThrow(UnzipError);
  });

  it('stops a ZIP bomb as soon as it inflates past the limit', async () => {
    const bomb = await zipEntries([{ name: 'a', data: new Uint8Array(5_000_000) }]);
    expect(bomb.length).toBeLessThan(10_000);
    const limits = { maxEntries: 10, maxEntryBytes: 1_000_000, maxTotalBytes: 1_000_000 };
    await expect(unzip(bomb, () => true, limits)).rejects.toThrow('too large');
  });

  it('bounds the total of all entries and their count', async () => {
    const archive = await zipEntries([
      { name: 'a', data: new Uint8Array(600) },
      { name: 'b', data: new Uint8Array(600) },
    ]);
    const tight = { maxEntries: 10, maxEntryBytes: 1000, maxTotalBytes: 1000 };
    await expect(unzip(archive, () => true, tight)).rejects.toThrow('too large');
    const few = { maxEntries: 1, maxEntryBytes: 1000, maxTotalBytes: 5000 };
    await expect(unzip(archive, () => true, few)).rejects.toThrow('too many parts');
  });
});
