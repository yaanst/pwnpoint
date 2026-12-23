import { type IDBPDatabase, openDB } from 'idb';
import {
  changePassphrase as rewrap,
  createKeyring,
  type Keyring,
  open,
  openJson,
  seal,
  sealJson,
  unlockKeyring,
} from './crypto';
import {
  CONTENT_STORES,
  type ContentStore,
  DB_NAME,
  DB_VERSION,
  type PwnPointDB,
  runMigrations,
  type StorageMode,
  type StoredRecord,
} from './schema';

/**
 * - `setup`: first run, the user must choose a passphrase (or opt out of encryption).
 * - `locked`: data is encrypted and the passphrase has not been entered yet.
 * - `ready`: reads and writes work.
 */
export type VaultState = 'setup' | 'locked' | 'ready';

/** Clear-text fields kept next to the sealed payload, for indexes and sorting. */
export interface RecordMeta {
  id: string;
  projectId?: string;
  findingId?: string;
  updatedAt?: number;
}

/** When an audit last changed, and when it was last saved to a file (or opened from one). */
export interface FileState {
  changedAt?: number;
  savedAt?: number;
}

/** The audit a record belongs to: the library and the report template belong to none. */
const auditOf = (store: ContentStore, r: { id: string; projectId?: string | undefined }) =>
  store === 'projects' ? r.id : r.projectId;

export class VaultLockedError extends Error {
  constructor() {
    super('The vault is locked. Enter your passphrase first.');
    this.name = 'VaultLockedError';
  }
}

export class Vault {
  private key: CryptoKey | null = null;

  private constructor(
    private readonly db: IDBPDatabase<PwnPointDB>,
    private mode: StorageMode | undefined,
    private iterations: number | undefined,
  ) {}

  /** Opens (and migrates) the database. `iterations` overrides PBKDF2 cost, for tests only. */
  static async open(options: { name?: string; iterations?: number } = {}): Promise<Vault> {
    const db = await openDB<PwnPointDB>(options.name ?? DB_NAME, DB_VERSION, {
      upgrade: (database, oldVersion, _newVersion, tx) => runMigrations(database, oldVersion, tx),
    });
    const mode = (await db.get('meta', 'mode')) as StorageMode | undefined;
    return new Vault(db, mode, options.iterations);
  }

  get state(): VaultState {
    if (!this.mode) return 'setup';
    if (this.mode === 'encrypted' && !this.key) return 'locked';
    return 'ready';
  }

  get encrypted(): boolean {
    return this.mode === 'encrypted';
  }

  close(): void {
    this.key = null;
    this.db.close();
  }

  /** Forgets the key. The passphrase is needed again to read anything. */
  lock(): void {
    this.key = null;
  }

  async unlock(passphrase: string): Promise<void> {
    const keyring = await this.keyring();
    this.key = await unlockKeyring(keyring, passphrase);
  }

  /** First-run choice. `null` means "no encryption" (the UI must have shown the risk). */
  async setup(passphrase: string | null): Promise<void> {
    if (this.mode) throw new Error('The vault is already set up.');
    if (passphrase === null) {
      await this.db.put('meta', 'plain', 'mode');
      this.mode = 'plain';
    } else {
      await this.enableEncryption(passphrase);
    }
  }

  /** Turns encryption on and re-encrypts every record in one transaction. */
  async enableEncryption(passphrase: string): Promise<void> {
    if (this.mode === 'encrypted') throw new Error('Encryption is already on.');
    const { keyring, key } = await createKeyring(passphrase, this.iterations);
    const records = await this.readAllDecoded();
    const sealed = await Promise.all(
      records.map(async ([store, r]) => [store, await encode(key, store, r)] as const),
    );
    const tx = this.db.transaction(['meta', ...CONTENT_STORES], 'readwrite');
    await Promise.all([
      ...sealed.map(([store, r]) => tx.objectStore(store).put(r)),
      tx.objectStore('meta').put(keyring, 'keyring'),
      tx.objectStore('meta').put('encrypted', 'mode'),
      tx.done,
    ]);
    this.mode = 'encrypted';
    this.key = key;
  }

  /** Turns encryption off (the vault must be unlocked) and stores every record in clear. */
  async disableEncryption(): Promise<void> {
    if (this.mode !== 'encrypted') throw new Error('Encryption is already off.');
    const records = await this.readAllDecoded();
    const plain = await Promise.all(
      records.map(async ([store, r]) => [store, await encode(null, store, r)] as const),
    );
    const tx = this.db.transaction(['meta', ...CONTENT_STORES], 'readwrite');
    await Promise.all([
      ...plain.map(([store, r]) => tx.objectStore(store).put(r)),
      tx.objectStore('meta').delete('keyring'),
      tx.objectStore('meta').put('plain', 'mode'),
      tx.done,
    ]);
    this.mode = 'plain';
    this.key = null;
  }

  async changePassphrase(oldPassphrase: string, newPassphrase: string): Promise<void> {
    const keyring = await rewrap(
      await this.keyring(),
      oldPassphrase,
      newPassphrase,
      this.iterations,
    );
    await this.db.put('meta', keyring, 'keyring');
  }

  private readonly listeners = new Set<() => void>();

  /** Calls `listener` after every record written or deleted (e.g. to refresh the navigation). */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    for (const l of this.listeners) l();
  }

  /**
   * Stores a record. `bytes` (optional) is binary content sealed separately; when omitted, the
   * record keeps the bytes it already had, so metadata edits never rewrite large images.
   */
  async put<T>(
    store: ContentStore,
    meta: RecordMeta,
    value: T,
    bytes?: Uint8Array<ArrayBuffer>,
  ): Promise<void> {
    const key = this.activeKey();
    const record: Decoded = { ...meta, updatedAt: meta.updatedAt ?? Date.now(), value };
    if (bytes) record.bytes = bytes;
    const encoded = await encode(key, store, record);
    if (!bytes) {
      const existing = await this.db.get(store, meta.id);
      if (existing?.bytes) encoded.bytes = existing.bytes;
    }
    const tx = this.db.transaction([store, 'meta'], 'readwrite');
    const audit = auditOf(store, meta);
    await Promise.all([
      tx.objectStore(store).put(encoded),
      ...(audit ? [tx.objectStore('meta').put(Date.now(), `changed:${audit}`)] : []),
      tx.done,
    ]);
    this.changed();
  }

  /** The binary content of a record, decrypted, or undefined if it has none. */
  async getBytes(store: ContentStore, id: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
    const key = this.activeKey();
    const stored = await this.db.get(store, id);
    return stored ? (await decode(key, store, stored, true)).bytes : undefined;
  }

  /** All evidence records of a finding (metadata only; bytes are not decrypted). */
  async listByFinding<T>(findingId: string): Promise<(RecordMeta & { value: T })[]> {
    const key = this.activeKey();
    const stored = await this.db.getAllFromIndex('evidence', 'findingId', findingId);
    const decoded = await Promise.all(stored.map((s) => decode(key, 'evidence', s)));
    return decoded.map(({ bytes: _bytes, ...d }) => ({ ...d, value: d.value as T }));
  }

  async get<T>(store: ContentStore, id: string): Promise<T | undefined> {
    const key = this.activeKey(); // check the lock before touching the database
    const stored = await this.db.get(store, id);
    return stored ? ((await decode(key, store, stored)).value as T) : undefined;
  }

  /** All values of a store, optionally only those with the given projectId. Newest first. */
  async list<T>(store: ContentStore, projectId?: string): Promise<(RecordMeta & { value: T })[]> {
    const key = this.activeKey();
    const stored =
      projectId !== undefined && store !== 'projects' && store !== 'themes' && store !== 'library'
        ? await this.db.getAllFromIndex(store, 'projectId', projectId)
        : await this.db.getAll(store);
    const decoded = await Promise.all(stored.map((s) => decode(key, store, s)));
    return decoded
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(({ bytes: _bytes, ...d }) => ({ ...d, value: d.value as T }));
  }

  /** Number of screenshots of each vulnerability, from the index alone: no image is read. */
  async evidenceCounts(): Promise<Map<string, number>> {
    this.activeKey();
    const counts = new Map<string, number>();
    const index = this.db.transaction('evidence').store.index('findingId');
    for (let c = await index.openKeyCursor(); c; c = await c.continue()) {
      counts.set(c.key, (counts.get(c.key) ?? 0) + 1);
    }
    return counts;
  }

  async delete(store: ContentStore, id: string): Promise<void> {
    this.activeKey();
    const stored = await this.db.get(store, id);
    if (!stored) return;
    const tx = this.db.transaction([store, 'meta'], 'readwrite');
    const audit = auditOf(store, stored);
    await Promise.all([
      tx.objectStore(store).delete(id),
      ...(audit ? [tx.objectStore('meta').put(Date.now(), `changed:${audit}`)] : []),
      tx.done,
    ]);
    this.changed();
  }

  /** Deletes an audit with every record that belongs to it, in one transaction. */
  async deleteAudit(projectId: string): Promise<void> {
    this.activeKey();
    const stores = ['findings', 'evidence', 'scenarios', 'recommendations'] as const;
    const tx = this.db.transaction(['meta', 'projects', ...stores], 'readwrite');
    for (const store of stores) {
      const keys = await tx.objectStore(store).index('projectId').getAllKeys(projectId);
      await Promise.all(keys.map((k) => tx.objectStore(store).delete(k)));
    }
    await Promise.all([
      tx.objectStore('projects').delete(projectId),
      tx.objectStore('meta').delete(`changed:${projectId}`),
      tx.objectStore('meta').delete(`saved:${projectId}`),
    ]);
    await tx.done;
    this.changed();
  }

  /** When an audit last changed and was last saved to a file. Empty for older data. */
  async fileState(projectId: string): Promise<FileState> {
    const at = async (key: 'changed' | 'saved') => {
      const v = await this.db.get('meta', `${key}:${projectId}`);
      return typeof v === 'number' ? v : undefined;
    };
    const [changedAt, savedAt] = [await at('changed'), await at('saved')];
    return { ...(changedAt ? { changedAt } : {}), ...(savedAt ? { savedAt } : {}) };
  }

  /** Remembers that everything in an audit up to `at` is in a file. */
  async markSaved(projectId: string, at = Date.now()): Promise<void> {
    await this.db.put('meta', at, `saved:${projectId}`);
    this.changed();
  }

  private async keyring(): Promise<Keyring> {
    const keyring = (await this.db.get('meta', 'keyring')) as Keyring | undefined;
    if (!keyring) throw new Error('No keyring: encryption is not set up.');
    return keyring;
  }

  /** The key to use for records: null in plain mode. Throws while setup or locked. */
  private activeKey(): CryptoKey | null {
    if (this.state !== 'ready') throw new VaultLockedError();
    return this.key;
  }

  private async readAllDecoded(): Promise<[ContentStore, Decoded][]> {
    const key = this.mode === 'encrypted' ? this.activeKey() : null;
    const out: [ContentStore, Decoded][] = [];
    for (const store of CONTENT_STORES) {
      for (const stored of await this.db.getAll(store)) {
        out.push([store, await decode(key, store, stored, true)]);
      }
    }
    return out;
  }
}

type Decoded = Required<Pick<RecordMeta, 'id' | 'updatedAt'>> &
  RecordMeta & { value: unknown; bytes?: Uint8Array<ArrayBuffer> };

const context = (store: ContentStore, id: string) => `${store}/${id}`;
const bytesContext = (store: ContentStore, id: string) => `${store}/${id}#bytes`;

async function encode(
  key: CryptoKey | null,
  store: ContentStore,
  r: Decoded,
): Promise<StoredRecord> {
  const { value, bytes, ...meta } = r;
  const clean: StoredRecord = { id: meta.id, updatedAt: meta.updatedAt, payload: { plain: value } };
  if (meta.projectId !== undefined) clean.projectId = meta.projectId;
  if (meta.findingId !== undefined) clean.findingId = meta.findingId;
  if (key) clean.payload = { sealed: await sealJson(key, value, context(store, meta.id)) };
  if (bytes) {
    clean.bytes = key
      ? { sealed: await seal(key, bytes, bytesContext(store, meta.id)) }
      : { plain: bytes };
  }
  return clean;
}

/** Decodes a stored record. Bytes are only decrypted when `withBytes` is set (they can be large). */
async function decode(
  key: CryptoKey | null,
  store: ContentStore,
  s: StoredRecord,
  withBytes = false,
): Promise<Decoded> {
  const { payload, bytes, ...meta } = s;
  let value: unknown;
  if ('plain' in payload) value = payload.plain;
  else if (!key) throw new VaultLockedError();
  else value = await openJson(key, payload.sealed, context(store, s.id));
  const out: Decoded = { ...meta, value };
  if (withBytes && bytes) {
    if ('plain' in bytes) out.bytes = bytes.plain;
    else if (!key) throw new VaultLockedError();
    else out.bytes = await open(key, bytes.sealed, bytesContext(store, s.id));
  }
  return out;
}
