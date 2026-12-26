/**
 * A small in-memory IndexedDB for the store tests: open with upgrade, and get, put, delete, clear
 * and getAllKeys on object stores with out-of-line keys. Databases are kept apart by name. Requests
 * answer on the next tick, and a write transaction commits the tick after. Each open is its own
 * connection; `versionChange()` asks every open one to close, as a deleteDatabase from another tab
 * does, and a closed connection refuses new transactions. An upgrade waits, as in a browser, while
 * an older connection stays open. `failWrites` refuses every commit, as a full disk does.
 */
type Request<T> = { result: T; error: Error | null; onsuccess: (() => void) | null; onerror: (() => void) | null };
type Transaction = { error: Error | null; oncomplete: (() => void) | null; onabort: (() => void) | null };
type Connection = { database: string; closed: boolean; onversionchange: (() => void) | null };

function respond<T>(work: () => T, then?: () => void): Request<T> {
  const req: Request<T> = { result: undefined as T, error: null, onsuccess: null, onerror: null };
  setTimeout(() => {
    try {
      req.result = work();
      req.onsuccess?.();
    } catch (error) {
      req.error = error as Error;
      req.onerror?.();
      return;
    }
    then?.();
  }, 0);
  return req;
}

export function createFakeIndexedDb({ refuse = false }: { refuse?: boolean } = {}) {
  const databases = new Map<string, { version: number; stores: Map<string, Map<string, unknown>> }>();
  const opened: string[] = [];
  const connections: Connection[] = [];
  const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));
  const databaseNamed = (name: string) => {
    let database = databases.get(name);
    if (!database) databases.set(name, (database = { version: 0, stores: new Map() }));
    return database;
  };
  const connect = (name: string) => {
    const { stores } = databaseNamed(name);
    const db = {
      database: name,
      closed: false,
      objectStoreNames: { contains: (store: string) => stores.has(store) },
      createObjectStore: (store: string) => stores.set(store, new Map()),
      onversionchange: null as (() => void) | null,
      close: () => {
        db.closed = true;
      },
      transaction: (store: string, mode?: string) => transaction(db, store, mode),
    };
    connections.push(db);
    return db;
  };
  const transaction = (db: Connection, name: string, mode: string = 'readonly') => {
    if (db.closed) throw new Error('InvalidStateError: The database connection is closing.');
    const data = databaseNamed(db.database).stores.get(name);
    if (!data) throw new Error(`No store ${name}`);
    const tx: Transaction & { objectStore: () => unknown } = { error: null, oncomplete: null, onabort: null, objectStore: () => os };
    const commit = () =>
      setTimeout(() => {
        if (!factory.failWrites) return tx.oncomplete?.();
        tx.error = new Error('QuotaExceededError');
        tx.onabort?.();
      }, 0);
    const write = (work: () => void) => {
      if (mode !== 'readwrite') throw new Error('ReadOnlyError');
      return respond(() => {
        if (!factory.failWrites) work();
      }, commit);
    };
    const os = {
      get: (key: string) => respond(() => clone(data.get(key))),
      put: (value: unknown, key: string) => write(() => void data.set(key, clone(value))),
      delete: (key: string) => write(() => void data.delete(key)),
      clear: () => write(() => data.clear()),
      getAllKeys: () => respond(() => [...data.keys()].sort()),
    };
    return tx;
  };
  const factory = {
    opened,
    failWrites: false,
    versionChange() {
      for (const db of connections) if (!db.closed) db.onversionchange?.();
    },
    /** Everything a database holds, as raw text. */
    raw(name: string): string {
      const stores = databases.get(name)?.stores ?? new Map<string, Map<string, unknown>>();
      return JSON.stringify([...stores].map(([store, data]) => [store, [...data]]));
    },
    version: (name: string) => databases.get(name)?.version ?? 0,
    names: () => [...databases.keys()],
    open(name: string, version = 1) {
      opened.push(name);
      const req = {
        result: connect(name),
        error: null as Error | null,
        onsuccess: null as (() => void) | null,
        onerror: null as (() => void) | null,
        onblocked: null as (() => void) | null,
        onupgradeneeded: null as (() => void) | null,
      };
      setTimeout(() => {
        if (refuse) {
          req.error = new Error('refused');
          req.onerror?.();
          return;
        }
        const database = databaseNamed(name);
        if (version > database.version) {
          const others = connections.filter((db) => db.database === name && db !== req.result);
          if (database.version > 0) {
            for (const db of others) if (!db.closed) db.onversionchange?.();
            if (others.some((db) => !db.closed)) return req.onblocked?.();
          }
          req.onupgradeneeded?.();
          database.version = version;
        }
        req.onsuccess?.();
      }, 0);
      return req;
    },
  };
  return factory as unknown as IDBFactory & {
    opened: string[];
    failWrites: boolean;
    versionChange: () => void;
    raw: (name: string) => string;
    version: (name: string) => number;
    names: () => string[];
  };
}
