import type { SyncOp, StoredDoc } from "@moonshine/shared";

export interface Env {
  DB: D1Database;
}

const DEFAULT_PULL_LIMIT = 500;
const MAX_PUSH_OPS = 100;

interface DocRow {
  collection: string;
  id: string;
  data: string;
  updated_at: number;
  deleted: number;
  seq: number;
}

function rowToDoc(row: DocRow): StoredDoc {
  return {
    collection: row.collection,
    id: row.id,
    data: JSON.parse(row.data),
    updatedAt: row.updated_at,
    deleted: row.deleted === 1,
    seq: row.seq,
  };
}

/** `GET /sync?since=<seq>&limit=<n>`: index-only, so an empty pull reads ~1 row. */
export async function handlePull(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const since = Number(url.searchParams.get("since") ?? "0") || 0;
  const limit = Math.min(Number(url.searchParams.get("limit")) || DEFAULT_PULL_LIMIT, DEFAULT_PULL_LIMIT);

  const result = await env.DB.prepare(
    "SELECT collection, id, data, updated_at, deleted, seq FROM docs WHERE seq > ? ORDER BY seq LIMIT ?",
  )
    .bind(since, limit)
    .all<DocRow>();

  const docs = result.results.map(rowToDoc);
  const seq = docs.length ? docs[docs.length - 1].seq : since;
  return Response.json({ docs, seq, more: docs.length === limit });
}

/** `POST /sync` with `{ ops: SyncOp[] }` (batched, up to 100). LWW per doc; deletes are tombstones. */
export async function handlePush(request: Request, env: Env): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { ops?: SyncOp[] } | null;
  const ops = body?.ops;
  if (!Array.isArray(ops) || ops.length === 0) {
    return Response.json({ error: "ops required" }, { status: 400 });
  }
  if (ops.length > MAX_PUSH_OPS) {
    return Response.json({ error: `at most ${MAX_PUSH_OPS} ops per push` }, { status: 400 });
  }

  let seq = (await env.DB.prepare("SELECT v FROM meta WHERE k = 'seq'").first<{ v: number }>())?.v ?? 0;
  const accepted: Array<{ collection: string; id: string }> = [];
  const rejected: StoredDoc[] = [];

  for (const op of ops) {
    if (!op || typeof op.collection !== "string" || typeof op.id !== "string" || typeof op.updatedAt !== "number") {
      return Response.json({ error: "invalid op" }, { status: 400 });
    }
    seq += 1;
    const data = JSON.stringify(op.deleted ? null : op.data);
    const result = await env.DB.prepare(
      `INSERT INTO docs (collection, id, data, updated_at, deleted, seq) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (collection, id) DO UPDATE SET
         data = excluded.data, updated_at = excluded.updated_at, deleted = excluded.deleted, seq = excluded.seq
       WHERE excluded.updated_at >= docs.updated_at`,
    )
      .bind(op.collection, op.id, data, op.updatedAt, op.deleted ? 1 : 0, seq)
      .run();

    if (result.meta.changes > 0) {
      accepted.push({ collection: op.collection, id: op.id });
    } else {
      seq -= 1; // this op was rejected; don't burn a sequence number on it
      const winner = await env.DB.prepare(
        "SELECT collection, id, data, updated_at, deleted, seq FROM docs WHERE collection = ? AND id = ?",
      )
        .bind(op.collection, op.id)
        .first<DocRow>();
      if (winner) rejected.push(rowToDoc(winner));
    }
  }

  await env.DB.prepare("UPDATE meta SET v = ? WHERE k = 'seq'").bind(seq).run();
  return Response.json({ accepted, rejected, seq });
}
