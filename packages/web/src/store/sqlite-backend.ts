// Desktop-only StoreBackend (localdb.ts), backed by the Tauri SQL plugin.
// Loaded with a dynamic import so a plain browser build never pulls in
// @tauri-apps/plugin-sql, which expects a Tauri runtime to talk to.
import Database from "@tauri-apps/plugin-sql";
import type { DocRecord, OutboxOp, StoreBackend } from "./localdb.js";

const DB_URL = "sqlite:moonshine.db";

let dbPromise: Promise<Database> | null = null;
function open(): Promise<Database> {
  if (!dbPromise) dbPromise = Database.load(DB_URL);
  return dbPromise;
}

interface DocRow {
  path: string;
  collection: string;
  id: string;
  data: string | null;
  updatedAt: number;
  deleted: number;
}

function rowToDoc(row: DocRow): DocRecord {
  return { path: row.path, collection: row.collection, id: row.id, data: row.data ? JSON.parse(row.data) : null, updatedAt: row.updatedAt, deleted: !!row.deleted };
}

interface OutboxRow {
  opId: number;
  collection: string;
  id: string;
  data: string | null;
  updatedAt: number;
  deleted: number;
}

function rowToOutbox(row: OutboxRow): OutboxOp {
  return { opId: row.opId, collection: row.collection, id: row.id, data: row.data ? JSON.parse(row.data) : null, updatedAt: row.updatedAt, deleted: !!row.deleted };
}

export const sqliteBackend: StoreBackend = {
  async getAllDocs() {
    const db = await open();
    const rows = await db.select<DocRow[]>("SELECT path, collection, id, data, updatedAt, deleted FROM docs");
    return rows.map(rowToDoc);
  },
  async putDoc(record) {
    const db = await open();
    await db.execute(
      `INSERT INTO docs (path, collection, id, data, updatedAt, deleted) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT(path) DO UPDATE SET data = $4, updatedAt = $5, deleted = $6`,
      [record.path, record.collection, record.id, record.data ? JSON.stringify(record.data) : null, record.updatedAt, record.deleted ? 1 : 0],
    );
  },
  async getAllOutbox() {
    const db = await open();
    const rows = await db.select<OutboxRow[]>("SELECT opId, collection, id, data, updatedAt, deleted FROM outbox ORDER BY opId");
    return rows.map(rowToOutbox);
  },
  async putOutbox(op) {
    const db = await open();
    const result = await db.execute("INSERT INTO outbox (collection, id, data, updatedAt, deleted) VALUES ($1, $2, $3, $4, $5)", [
      op.collection,
      op.id,
      op.data ? JSON.stringify(op.data) : null,
      op.updatedAt,
      op.deleted ? 1 : 0,
    ]);
    return result.lastInsertId!;
  },
  async deleteOutbox(opId) {
    const db = await open();
    await db.execute("DELETE FROM outbox WHERE opId = $1", [opId]);
  },
};
