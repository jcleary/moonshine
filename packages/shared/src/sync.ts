// Sync protocol types and the last-write-wins merge rules, shared by the
// Worker and the client. See docs/DATA_MODEL.md "Sync protocol".

export interface StoredDoc {
  collection: string;
  id: string;
  data: unknown;
  updatedAt: number; // ms epoch; the LWW key
  deleted: boolean;
  seq: number;
}

export interface SyncOp {
  collection: string;
  id: string;
  data: unknown;
  updatedAt: number;
  deleted?: boolean;
}

export interface PullResponse {
  docs: StoredDoc[];
  seq: number;
  more: boolean;
}

/**
 * Server-side LWW rule for an incoming write: accept it over whatever is
 * stored unless the stored copy is strictly newer. Equal `updatedAt` accepts
 * the incoming op, so retrying the same write is idempotent.
 */
export function shouldApplyOp(op: SyncOp, existing: StoredDoc | null): boolean {
  if (!existing) return true;
  return op.updatedAt >= existing.updatedAt;
}

/**
 * Client-side merge rule on pull: apply the server's doc unless the local
 * outbox has a pending write for the same doc that is strictly newer.
 */
export function shouldApplyPulledDoc(
  serverDoc: Pick<StoredDoc, "updatedAt">,
  pendingOutboxOp: Pick<SyncOp, "updatedAt"> | null,
): boolean {
  if (!pendingOutboxOp) return true;
  return pendingOutboxOp.updatedAt <= serverDoc.updatedAt;
}

/** Deletes are tombstones: keep the key, drop the data, keep `updatedAt`. */
export function toTombstone(op: SyncOp): SyncOp {
  return { collection: op.collection, id: op.id, data: null, updatedAt: op.updatedAt, deleted: true };
}
