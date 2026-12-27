// Keeps the imported GTFS archive in the browser so it survives a reload.
const DB = "kuwait-radar";
const STORE = "gtfs";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export interface StoredFeed {
  name: string;
  importedAt: number;
  bytes: Uint8Array;
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const saveFeed = (f: StoredFeed) => run("readwrite", (s) => s.put(f, "feed"));
export const loadFeed = () => run<StoredFeed | undefined>("readonly", (s) => s.get("feed"));
export const clearFeed = () => run("readwrite", (s) => s.delete("feed"));
