/**
 * A small in-memory IndexedDB for the store tests: open with upgrade, and get, put, delete, clear
 * and getAllKeys on object stores with out-of-line keys. Requests answer on the next tick.
 */
type Request<T> = { result: T; error: Error | null; onsuccess: (() => void) | null; onerror: (() => void) | null };

function respond<T>(work: () => T): Request<T> {
  const req: Request<T> = { result: undefined as T, error: null, onsuccess: null, onerror: null };
  setTimeout(() => {
    try {
      req.result = work();
      req.onsuccess?.();
    } catch (error) {
      req.error = error as Error;
      req.onerror?.();
    }
  }, 0);
  return req;
}

export function createFakeIndexedDb({ refuse = false }: { refuse?: boolean } = {}) {
  const stores = new Map<string, Map<string, unknown>>();
  const opened: string[] = [];
  const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));
  const db = {
    objectStoreNames: { contains: (name: string) => stores.has(name) },
    createObjectStore: (name: string) => stores.set(name, new Map()),
    onversionchange: null as (() => void) | null,
    close: () => undefined,
    transaction: (name: string) => {
      const data = stores.get(name);
      if (!data) throw new Error(`No store ${name}`);
      return {
        objectStore: () => ({
          get: (key: string) => respond(() => clone(data.get(key))),
          put: (value: unknown, key: string) => respond(() => void data.set(key, clone(value))),
          delete: (key: string) => respond(() => void data.delete(key)),
          clear: () => respond(() => data.clear()),
          getAllKeys: () => respond(() => [...data.keys()].sort()),
        }),
      };
    },
  };
  const factory = {
    opened,
    open(name: string) {
      opened.push(name);
      const req = {
        result: db,
        error: null as Error | null,
        onsuccess: null as (() => void) | null,
        onerror: null as (() => void) | null,
        onupgradeneeded: null as (() => void) | null,
      };
      setTimeout(() => {
        if (refuse) {
          req.error = new Error('refused');
          req.onerror?.();
          return;
        }
        req.onupgradeneeded?.();
        req.onsuccess?.();
      }, 0);
      return req;
    },
  };
  return factory as unknown as IDBFactory & { opened: string[] };
}
