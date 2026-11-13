export interface OfflineStorage {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
  clear(): Promise<void>;
  clearExcept(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export class MemoryOfflineStorage implements OfflineStorage {
  private values = new Map<string, unknown>();
  async get<T>(key: string): Promise<T | undefined> {
    const value = this.values.get(key);
    return value === undefined ? undefined : (structuredClone(value) as T);
  }
  async set<T>(key: string, value: T): Promise<void> {
    this.values.set(key, structuredClone(value));
  }
  async delete(key: string): Promise<void> {
    this.values.delete(key);
  }
  async clear(): Promise<void> {
    this.values.clear();
  }
  async clearExcept(key: string): Promise<void> {
    const value = this.values.get(key);
    this.values.clear();
    if (value !== undefined) this.values.set(key, value);
  }
  async keys(): Promise<string[]> { return [...this.values.keys()]; }
}

export class IndexedDbOfflineStorage implements OfflineStorage {
  private database: Promise<IDBDatabase>;
  constructor(
    factory: IDBFactory = indexedDB,
    dbName = "local-recipe-book-offline"
  ) {
    this.database = new Promise((resolve, reject) => {
      const request = factory.open(dbName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore("kv");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () =>
        reject(new Error("Offline database is blocked"));
    });
  }
  private async execute<T>(
    mode: IDBTransactionMode,
    action: (store: IDBObjectStore) => IDBRequest<T>
  ): Promise<T> {
    const db = await this.database;
    return new Promise((resolve, reject) => {
      const transaction = db.transaction("kv", mode);
      const request = action(transaction.objectStore("kv"));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error ?? request.error);
      transaction.onabort = () =>
        reject(
          transaction.error ?? new Error("Offline database transaction aborted")
        );
    });
  }
  get<T>(key: string): Promise<T | undefined> {
    return this.execute("readonly", (store) => store.get(key));
  }
  async set<T>(key: string, value: T): Promise<void> {
    await this.execute("readwrite", (store) => store.put(value, key));
  }
  async delete(key: string): Promise<void> {
    await this.execute("readwrite", (store) => store.delete(key));
  }
  async clear(): Promise<void> {
    await this.execute("readwrite", (store) => store.clear());
  }
  async clearExcept(key: string): Promise<void> {
    const db = await this.database;
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction("kv", "readwrite");
      const store = transaction.objectStore("kv");
      const request = store.openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (cursor.key !== key) cursor.delete();
        cursor.continue();
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? request.error);
      transaction.onabort = () => reject(transaction.error ?? new Error("Offline database transaction aborted"));
    });
  }
  async keys(): Promise<string[]> {
    return this.execute("readonly", (store) => store.getAllKeys()).then((keys) => keys.map(String));
  }
}

export function createMemoryOfflineStorage(): OfflineStorage {
  return new MemoryOfflineStorage();
}
export function createIndexedDbOfflineStorage(
  dbName = "local-recipe-book-offline"
): OfflineStorage {
  return new IndexedDbOfflineStorage(indexedDB, dbName);
}

let storage: OfflineStorage | null = null;
export function getOfflineStorage(): OfflineStorage {
  return (storage ??=
    typeof indexedDB === "undefined"
      ? new MemoryOfflineStorage()
      : new IndexedDbOfflineStorage());
}
export function setOfflineStorageForTests(value: OfflineStorage | null): void {
  storage = value;
}

export async function computeScopeKey(
  url: string,
  token: string
): Promise<string> {
  const bytes = new TextEncoder().encode(`${url}\n${token}`);
  if (globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, "0")
    ).join("");
  }
  // Deterministic non-cryptographic fallback for environments without Web Crypto.
  let a = 2166136261,
    b = 2246822519;
  for (const byte of bytes) {
    a = Math.imul(a ^ byte, 16777619);
    b = Math.imul(b ^ byte, 3266489917);
  }
  return `fallback-${(a >>> 0).toString(16).padStart(8, "0")}${(b >>> 0).toString(16).padStart(8, "0")}`;
}
