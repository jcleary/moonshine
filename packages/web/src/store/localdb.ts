// A thin client over IndexedDB shaped like the legacy app's `db.doc()` /
// `db.collection()` API (CLAUDE.md "keep the legacy db.doc(path) /
// db.collection(name) shape ... as a thin client over the local store, so
// ported UI code barely changes"). Every write also queues an outbox op for
// the sync engine (store/sync.ts). Collections are small (one person's data),
// so each is held fully in memory once loaded; IndexedDB is just the
// durable copy.

const DB_NAME = "moonshine";
const DB_VERSION = 1;
const DOCS_STORE = "docs";
const OUTBOX_STORE = "outbox";

export interface DocRecord {
  path: string; // `${collection}/${id}`
  collection: string;
  id: string;
  data: Record<string, unknown> | null; // null when deleted (tombstone)
  updatedAt: number;
  deleted: boolean;
}

export interface OutboxOp {
  opId: number;
  collection: string;
  id: string;
  data: Record<string, unknown> | null;
  updatedAt: number;
  deleted: boolean;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DOCS_STORE)) {
          const docs = db.createObjectStore(DOCS_STORE, { keyPath: "path" });
          docs.createIndex("collection", "collection");
        }
        if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
          db.createObjectStore(OUTBOX_STORE, { keyPath: "opId", autoIncrement: true });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAll(store: string): Promise<unknown[]> {
  const db = await openDb();
  const tx = db.transaction(store, "readonly");
  return reqToPromise(tx.objectStore(store).getAll());
}

async function idbPut(store: string, value: unknown): Promise<IDBValidKey> {
  const db = await openDb();
  const tx = db.transaction(store, "readwrite");
  return reqToPromise(tx.objectStore(store).put(value));
}

async function idbDelete(store: string, key: IDBValidKey): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(store, "readwrite");
  await reqToPromise(tx.objectStore(store).delete(key));
}

// In-memory mirror of the `docs` store, loaded once and kept live.
const cache = new Map<string, Map<string, DocRecord>>();
let cacheLoaded: Promise<void> | null = null;
const listeners = new Map<string, Set<() => void>>();

async function ensureCacheLoaded(): Promise<void> {
  if (!cacheLoaded) {
    cacheLoaded = (async () => {
      const rows = (await idbGetAll(DOCS_STORE)) as DocRecord[];
      for (const row of rows) {
        getCollectionMap(row.collection).set(row.id, row);
      }
    })();
  }
  return cacheLoaded;
}

function getCollectionMap(collection: string): Map<string, DocRecord> {
  let map = cache.get(collection);
  if (!map) {
    map = new Map();
    cache.set(collection, map);
  }
  return map;
}

function notify(collection: string): void {
  for (const fn of listeners.get(collection) ?? []) fn();
}

function subscribe(collection: string, fn: () => void): () => void {
  let set = listeners.get(collection);
  if (!set) {
    set = new Set();
    listeners.set(collection, set);
  }
  set.add(fn);
  return () => set!.delete(fn);
}

let onLocalWrite: (() => void) | null = null;
/** Lets store/sync.ts know a write happened, so it can debounce a push soon. */
export function setLocalWriteHook(fn: () => void): void {
  onLocalWrite = fn;
}

async function writeDoc(collection: string, id: string, data: Record<string, unknown> | null, deleted: boolean): Promise<void> {
  await ensureCacheLoaded();
  const now = Date.now();
  const record: DocRecord = { path: `${collection}/${id}`, collection, id, data, updatedAt: now, deleted };
  await idbPut(DOCS_STORE, record);
  getCollectionMap(collection).set(id, record);
  const opId = (await idbPut(OUTBOX_STORE, { collection, id, data, updatedAt: now, deleted })) as number;
  void opId;
  notify(collection);
  onLocalWrite?.();
}

/** Applies a doc pulled from the server, or a tombstone override after a rejected push. Never re-queues an outbox op. */
export async function applyRemoteDoc(collection: string, id: string, data: Record<string, unknown> | null, updatedAt: number, deleted: boolean): Promise<void> {
  await ensureCacheLoaded();
  const record: DocRecord = { path: `${collection}/${id}`, collection, id, data, updatedAt, deleted };
  await idbPut(DOCS_STORE, record);
  getCollectionMap(collection).set(id, record);
  notify(collection);
}

export function getLocalDoc(collection: string, id: string): DocRecord | undefined {
  return cache.get(collection)?.get(id);
}

export async function readOutbox(): Promise<OutboxOp[]> {
  await ensureCacheLoaded();
  return (await idbGetAll(OUTBOX_STORE)) as OutboxOp[];
}

export async function removeOutboxOps(opIds: number[]): Promise<void> {
  await Promise.all(opIds.map((id) => idbDelete(OUTBOX_STORE, id)));
}

export interface DocSnapshot {
  id: string;
  exists: boolean;
  data(): Record<string, unknown>;
}

function toSnapshot(id: string, record: DocRecord | undefined): DocSnapshot {
  const exists = !!record && !record.deleted;
  return { id, exists, data: () => (exists ? { ...record!.data } : {}) };
}

export interface DocRef {
  id: string;
  get(): Promise<DocSnapshot>;
  set(data: Record<string, unknown>): Promise<void>;
  update(data: Record<string, unknown>): Promise<void>;
  delete(): Promise<void>;
  onSnapshot(onNext: (snap: DocSnapshot) => void): () => void;
}

function docRef(collection: string, id: string): DocRef {
  return {
    id,
    async get() {
      await ensureCacheLoaded();
      return toSnapshot(id, getCollectionMap(collection).get(id));
    },
    async set(data) {
      await writeDoc(collection, id, { ...data }, false);
    },
    async update(data) {
      await ensureCacheLoaded();
      const existing = getCollectionMap(collection).get(id);
      const base = existing && !existing.deleted ? existing.data ?? {} : {};
      await writeDoc(collection, id, { ...base, ...data }, false);
    },
    async delete() {
      await writeDoc(collection, id, null, true);
    },
    onSnapshot(onNext) {
      let active = true;
      const emit = () => {
        if (active) onNext(toSnapshot(id, getCollectionMap(collection).get(id)));
      };
      ensureCacheLoaded().then(emit);
      const unsubscribe = subscribe(collection, emit);
      return () => {
        active = false;
        unsubscribe();
      };
    },
  };
}

type WhereOp = "==" | "!=" | ">" | ">=" | "<" | "<=";

interface QuerySpec {
  where: Array<{ field: string; op: WhereOp; value: unknown }>;
  orderBy?: { field: string; direction: "asc" | "desc" };
  limitTo?: number;
}

function matchesWhere(data: Record<string, unknown>, field: string, op: WhereOp, value: unknown): boolean {
  const actual = data[field];
  switch (op) {
    case "==":
      return actual === value;
    case "!=":
      return actual !== value;
    case ">":
      return (actual as never) > (value as never);
    case ">=":
      return (actual as never) >= (value as never);
    case "<":
      return (actual as never) < (value as never);
    case "<=":
      return (actual as never) <= (value as never);
  }
}

function runQuery(collection: string, spec: QuerySpec): DocSnapshot[] {
  let rows = [...getCollectionMap(collection).values()].filter((r) => !r.deleted);
  for (const w of spec.where) rows = rows.filter((r) => matchesWhere(r.data ?? {}, w.field, w.op, w.value));
  if (spec.orderBy) {
    const { field, direction } = spec.orderBy;
    rows.sort((a, b) => {
      const av = (a.data ?? {})[field],
        bv = (b.data ?? {})[field];
      const cmp = av! < bv! ? -1 : av! > bv! ? 1 : 0;
      return direction === "desc" ? -cmp : cmp;
    });
  }
  if (spec.limitTo != null) rows = rows.slice(0, spec.limitTo);
  return rows.map((r) => toSnapshot(r.id, r));
}

export interface QuerySnapshot {
  docs: DocSnapshot[];
}

export interface CollectionRef {
  doc(id?: string): DocRef;
  where(field: string, op: WhereOp, value: unknown): CollectionRef;
  orderBy(field: string, direction?: "asc" | "desc"): CollectionRef;
  limit(n: number): CollectionRef;
  onSnapshot(onNext: (snap: QuerySnapshot) => void): () => void;
}

function collectionRef(collection: string, spec: QuerySpec = { where: [] }): CollectionRef {
  return {
    doc(id) {
      return docRef(collection, id ?? crypto.randomUUID());
    },
    where(field, op, value) {
      return collectionRef(collection, { ...spec, where: [...spec.where, { field, op, value }] });
    },
    orderBy(field, direction = "asc") {
      return collectionRef(collection, { ...spec, orderBy: { field, direction } });
    },
    limit(n) {
      return collectionRef(collection, { ...spec, limitTo: n });
    },
    onSnapshot(onNext) {
      let active = true;
      const emit = () => {
        if (active) onNext({ docs: runQuery(collection, spec) });
      };
      ensureCacheLoaded().then(emit);
      const unsubscribe = subscribe(collection, emit);
      return () => {
        active = false;
        unsubscribe();
      };
    },
  };
}

export const db = {
  doc(path: string): DocRef {
    const i = path.indexOf("/");
    return docRef(path.slice(0, i), path.slice(i + 1));
  },
  collection(name: string): CollectionRef {
    return collectionRef(name);
  },
};
