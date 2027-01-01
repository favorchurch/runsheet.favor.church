import type { ServicePlan } from '@/lib/v3/plan/types';
import { isRestrictedPreacherNoteField, sanitizeSnapshotForStorage } from '@/lib/v3/store/redaction';
import { mayUseDevice, takeDevice } from './deviceTurn';
import type { CachedPlan, CachedServicePlan, OfflineDraft, OfflineIdentity } from './types';

/**
 * The device copy of runsheets for offline reading and editing (SPEC "Offline and reconciliation").
 * Everything is kept in IndexedDB, keyed by person id and campus, and belongs to one person: a
 * different person signing in on the device clears it first, and signing out deletes it.
 * Restricted preacher notes are never written here.
 */

/** Shared with src/v3/offline/serviceWorkerSource.ts, which deletes the database on sign-out. */
export const OFFLINE_DB_NAME = 'runsheet-v3-offline';
const DB_VERSION = 1;
export const OFFLINE_STORES = ['meta', 'plans', 'drafts'] as const;
export type OfflineStoreName = (typeof OFFLINE_STORES)[number];

/** A minimal key-value area: IndexedDB in the browser, memory in tests and fixtures. */
export interface KeyValueArea<S extends string = OfflineStoreName> {
  get<T>(store: S, key: string): Promise<T | undefined>;
  /** With `over`, only when it says yes to what is there, in the same transaction, so that no other tab comes between. */
  put(store: S, key: string, value: unknown, over?: (held: unknown) => boolean): Promise<void>;
  delete(store: S, key: string): Promise<void>;
  /** Empties the store, unless `onlyIf` says no at the moment the work would start. */
  clear(store: S, onlyIf?: () => boolean): Promise<void>;
  keys(store: S): Promise<string[]>;
}

export function createMemoryArea(): KeyValueArea {
  const data = new Map<OfflineStoreName, Map<string, unknown>>(OFFLINE_STORES.map((name) => [name, new Map()]));
  // Values are copied in and out, as IndexedDB's structured clone does (they are plain JSON).
  const copy = <T>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T));
  return {
    get: async <T>(store: OfflineStoreName, key: string) => copy(data.get(store)!.get(key) as T | undefined),
    put: async (store, key, value, over) => {
      if (!over || over(copy(data.get(store)!.get(key)))) data.get(store)!.set(key, copy(value));
    },
    delete: async (store, key) => {
      data.get(store)!.delete(key);
    },
    clear: async (store, onlyIf) => {
      if (!onlyIf || onlyIf()) data.get(store)!.clear();
    },
    keys: async (store) => [...data.get(store)!.keys()],
  };
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * A write is kept only once its transaction has committed: a full disk or quota can refuse it after
 * the request itself succeeded.
 */
function committed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}

/** Opens the offline database, or resolves null where IndexedDB is missing or refused (private mode). */
export async function openIndexedDbArea(factory: IDBFactory | undefined = globalThis.indexedDB): Promise<KeyValueArea | null> {
  return openArea(factory, OFFLINE_DB_NAME, DB_VERSION, OFFLINE_STORES);
}

/** Opens one database of out-of-line keyed stores, or resolves null as openIndexedDbArea does. */
export async function openArea<S extends string>(
  factory: IDBFactory | undefined,
  database: string,
  version: number,
  stores: readonly S[],
): Promise<KeyValueArea<S> | null> {
  if (!factory) return null;
  let connection: Promise<IDBDatabase> | null = null;
  const connect = () => {
    if (connection) return connection;
    const opening = (async () => {
      const open = factory.open(database, version);
      open.onupgradeneeded = () => {
        for (const name of stores) if (!open.result.objectStoreNames.contains(name)) open.result.createObjectStore(name);
      };
      const db = await request(open);
      // Another tab deleting the database (sign-out) must not be blocked by this connection. The
      // next read or write opens a new one, so this page keeps a device copy once someone signs in again.
      db.onversionchange = () => {
        db.close();
        if (connection === opening) connection = null;
      };
      return db;
    })();
    connection = opening;
    opening.catch(() => {
      if (connection === opening) connection = null;
    });
    return opening;
  };
  try {
    await connect();
  } catch {
    return null;
  }

  const run = async <T>(store: S, mode: IDBTransactionMode, work: (os: IDBObjectStore) => IDBRequest<T>, onlyIf?: () => boolean) => {
    const db = await connect();
    // Nothing may come between this and the transaction, which the browser then orders before any later one.
    if (onlyIf && !onlyIf()) return undefined as T;
    const transaction = db.transaction(store, mode);
    const done = mode === 'readwrite' ? committed(transaction) : null;
    const [result] = await Promise.all([request(work(transaction.objectStore(store))), done]);
    return result;
  };
  return {
    get: <T>(store: S, key: string) => run(store, 'readonly', (os) => os.get(key) as IDBRequest<T | undefined>),
    put: async (store, key, value, over) => {
      if (!over) return void (await run(store, 'readwrite', (os) => os.put(value, key)));
      const transaction = (await connect()).transaction(store, 'readwrite');
      const os = transaction.objectStore(store);
      await new Promise<void>((resolve, reject) => {
        transaction.onabort = () => reject(transaction.error);
        const held = os.get(key);
        held.onerror = () => reject(held.error);
        held.onsuccess = () => {
          if (!over(held.result)) return resolve();
          transaction.oncomplete = () => resolve();
          const written = os.put(value, key);
          written.onerror = () => reject(written.error);
        };
      });
    },
    delete: async (store, key) => {
      await run(store, 'readwrite', (os) => os.delete(key));
    },
    clear: async (store, onlyIf) => {
      await run(store, 'readwrite', (os) => os.clear(), onlyIf);
    },
    keys: async (store) => (await run(store, 'readonly', (os) => os.getAllKeys())).map(String),
  };
}

/** A plan as it may be kept on the device: preacher notes, restricted fields and key role people lists removed. */
export function toCachedServicePlan(plan: ServicePlan | CachedServicePlan): CachedServicePlan {
  const rest: CachedServicePlan & { preacherNotes?: unknown } = { ...plan };
  if (rest.preacherNotes !== undefined) rest.notesSectionShown = true;
  delete rest.preacherNotes;
  // Both are about one answer of the server, not about the runsheet.
  delete rest.rosterAgeMs;
  delete rest.readIncomplete;
  rest.keyRoles = (plan.keyRoles ?? []).map(({ people: _people, ...role }) => role);
  return sanitizeSnapshotForStorage(rest);
}

/** Cache key: person, campus and runsheet. */
export function offlineKey(identity: OfflineIdentity, channelId: number): string {
  return [identity.personId, encodeURIComponent(identity.campus), channelId].join('|');
}

export function ownedBy(key: string, personId: number): boolean {
  return key.startsWith(`${personId}|`);
}

/**
 * The localStorage key saying that a sign-out still owes this device a clear. It is written before the clear
 * starts, so it outlives a page that leaves while the store is stuck. While it is there, no copy is read or
 * written. It holds no name, id or data.
 */
export const CLEAR_OWED_KEY = 'runsheet-v3-clear-owed';

export function clearIsOwed(): boolean {
  try {
    return globalThis.localStorage.getItem(CLEAR_OWED_KEY) !== null;
  } catch {
    return false;
  }
}

/** False when the browser refuses storage: the clear is then only tried, never owed. */
export function oweClear(): boolean {
  try {
    globalThis.localStorage.setItem(CLEAR_OWED_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

function forgetOwedClear(): void {
  try {
    globalThis.localStorage.removeItem(CLEAR_OWED_KEY);
  } catch {
    // Left there, the next load only clears again.
  }
}

interface IdentityRecord {
  personId: number;
}

export class OfflineStore {
  constructor(
    private readonly area: KeyValueArea,
    /** False for the in-memory fallback, which keeps nothing from one visit to the next. */
    readonly onDevice = true,
  ) {}

  /**
   * Makes the device copy belong to this person. When it held someone else's (or nobody's), every
   * cached plan and offline change is removed first. Resolves true when something was cleared.
   */
  async ensureIdentity(personId: number): Promise<boolean> {
    // What a sign-out left goes before anyone claims the device. When another tab finished it while this one
    // waited, the device may already be the next sign-in's: this load claims nothing.
    if (clearIsOwed() && !(await this.clear(true))) return false;
    const current = await this.area.get<IdentityRecord>('meta', 'identity');
    if (current?.personId === personId) return false;
    // The device changed hands while this claim waited: it is no longer this page's to take.
    if (!mayUseDevice()) return false;
    // Tells the last person's other tabs. After a sign-out they know already.
    if (current) takeDevice();
    // Nobody owns the copy while it is emptied, so a write still under way for the last person is undone.
    await this.area.delete('meta', 'identity');
    await this.clearData();
    if (!mayUseDevice()) return false;
    await this.area.put('meta', 'identity', {
      personId,
    } satisfies IdentityRecord);
    // A sign-out starts its turn before it clears. When one fell between the check and the write, this record may
    // have come after its clear, so it goes again. Without it nothing else is read or kept.
    if (!mayUseDevice()) {
      if ((await this.area.get<IdentityRecord>('meta', 'identity'))?.personId === personId) await this.area.delete('meta', 'identity');
      return false;
    }
    return Boolean(current);
  }

  /**
   * The person the device copy belongs to, or null. Nobody's while a clear is owed, and for a document that has
   * ended or whose turn is over: every read and save asks here.
   */
  async currentPersonId(): Promise<number | null> {
    if (clearIsOwed()) return null;
    const owner = (await this.area.get<IdentityRecord>('meta', 'identity'))?.personId ?? null;
    return mayUseDevice() ? owner : null;
  }

  async savePlan(
    identity: OfflineIdentity,
    entry: Omit<CachedPlan, 'personId' | 'campus' | 'plan'> & {
      plan: ServicePlan | CachedServicePlan;
    },
  ): Promise<void> {
    if ((await this.currentPersonId()) !== identity.personId) return;
    const cached: CachedPlan = {
      ...entry,
      personId: identity.personId,
      campus: identity.campus,
      plan: toCachedServicePlan(entry.plan),
    };
    await this.writeCopy(identity.personId, offlineKey(identity, entry.channelId), cached);
  }

  /**
   * Keeps a copy in `plans`, only while the device copy is this person's. A sign-out or account switch
   * in another tab can land between that check and the write, so it is checked again and undone.
   */
  async writeCopy(personId: number, key: string, value: unknown, over?: (held: unknown) => boolean): Promise<void> {
    if ((await this.currentPersonId()) !== personId) return;
    await this.area.put('plans', key, value, over);
    if ((await this.currentPersonId()) !== personId) await this.area.delete('plans', key);
  }

  /** What `read` answers, or null unless the device copy is this person's both before and after it. */
  async readAs<T>(personId: number, read: (area: KeyValueArea) => Promise<T>): Promise<T | null> {
    if ((await this.currentPersonId()) !== personId) return null;
    const value = await read(this.area);
    return (await this.currentPersonId()) === personId ? value : null;
  }

  /** Removes this person's copies of one runsheet, under any campus. Their draft is not a copy and stays. */
  async deletePlans(personId: number, channelId: number): Promise<void> {
    if ((await this.currentPersonId()) !== personId) return;
    const keys = (await this.area.keys('plans')).filter((key) => ownedBy(key, personId) && key.endsWith(`|${channelId}`));
    await Promise.all(keys.map((key) => this.area.delete('plans', key)));
  }

  /** Removes this person's copies that `stale` picks. Drafts are not copies and stay. */
  async deleteCopies(personId: number, stale: (copy: { stamp?: unknown }) => boolean): Promise<void> {
    if ((await this.currentPersonId()) !== personId) return;
    for (const key of await this.area.keys('plans')) {
      const copy = await this.area.get<{ stamp?: unknown }>('plans', key);
      if (copy && stale(copy)) await this.area.delete('plans', key);
    }
  }

  async loadPlan(identity: OfflineIdentity, channelId: number): Promise<CachedPlan | null> {
    if ((await this.currentPersonId()) !== identity.personId) return null;
    return (await this.area.get<CachedPlan>('plans', offlineKey(identity, channelId))) ?? null;
  }

  /** Every runsheet cached for this person, newest confirmation first. */
  async listPlans(personId: number): Promise<CachedPlan[]> {
    if ((await this.currentPersonId()) !== personId) return [];
    const keys = (await this.area.keys('plans')).filter((key) => ownedBy(key, personId));
    const plans = await Promise.all(keys.map((key) => this.area.get<CachedPlan>('plans', key)));
    return plans.filter((p): p is CachedPlan => Boolean(p)).sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt));
  }

  async saveDraft(draft: OfflineDraft): Promise<void> {
    const identity = { personId: draft.personId, campus: draft.campus };
    if ((await this.currentPersonId()) !== identity.personId) return;
    const kept: OfflineDraft = {
      ...draft,
      base: toCachedServicePlan(draft.base),
      fields: draft.fields.filter((f) => !isRestrictedPreacherNoteField(f.field)),
    };
    await this.area.put('drafts', offlineKey(identity, draft.channelId), kept);
  }

  async loadDraft(identity: OfflineIdentity, channelId: number): Promise<OfflineDraft | null> {
    if ((await this.currentPersonId()) !== identity.personId) return null;
    return (await this.area.get<OfflineDraft>('drafts', offlineKey(identity, channelId))) ?? null;
  }

  async deleteDraft(identity: OfflineIdentity, channelId: number): Promise<void> {
    await this.area.delete('drafts', offlineKey(identity, channelId));
  }

  /**
   * Removes everything, including whose copy it was (sign-out). `owed`: the mark asks for it, so each part is
   * removed only while the mark is still there, and the mark goes once all of them are. Resolves false when
   * another clear got there first: what is on the device by then may be the next sign-in's.
   */
  async clear(owed: boolean = clearIsOwed()): Promise<boolean> {
    let overtaken = false;
    const stillOwed = () => {
      const there = !owed || clearIsOwed();
      if (!there) overtaken = true;
      return there;
    };
    await this.area.clear('meta', stillOwed);
    await this.clearData(stillOwed);
    // The memory fallback has removed nothing that is on the device.
    if (owed && !overtaken && this.onDevice) forgetOwedClear();
    return !overtaken;
  }

  private async clearData(onlyIf?: () => boolean): Promise<void> {
    await this.area.clear('plans', onlyIf);
    await this.area.clear('drafts', onlyIf);
  }
}

let shared: Promise<OfflineStore> | null = null;

/** The device store for this page: IndexedDB when the browser allows it, memory otherwise. */
export function getOfflineStore(): Promise<OfflineStore> {
  shared ??= openIndexedDbArea().then((area) => new OfflineStore(area ?? createMemoryArea(), area !== null));
  return shared;
}
