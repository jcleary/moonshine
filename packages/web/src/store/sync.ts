// The sync engine: flushes the local outbox to the Worker, then pulls new
// docs, per docs/DATA_MODEL.md "Sync protocol". Device pairing and the
// bearer token are device-only state (kept in localStorage for now; the
// Tauri shell moves them to the Keychain in phase 3).
import { shouldApplyPulledDoc } from "@moonshine/shared";
import { applyRemoteDoc, getLocalDoc, readOutbox, removeOutboxOps, setLocalWriteHook } from "./localdb.js";

const TOKEN_KEY = "moonshine-device-token";
const SEQ_KEY = "moonshine-sync-seq";
const PUSH_BATCH = 100;
const PULL_LIMIT = 500;
const POLL_MS = 60_000;
const AFTER_WRITE_DEBOUNCE_MS = 1000;

export function apiBase(): string {
  return (import.meta.env.VITE_API_BASE as string | undefined) ?? "http://127.0.0.1:8787";
}

export function getDeviceToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

function setDeviceToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

function getSeq(): number {
  return Number(localStorage.getItem(SEQ_KEY) ?? "0") || 0;
}

function setSeq(seq: number): void {
  localStorage.setItem(SEQ_KEY, String(seq));
}

async function api(path: string, init?: RequestInit): Promise<Response> {
  const token = getDeviceToken();
  const headers = new Headers(init?.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return fetch(`${apiBase()}${path}`, { ...init, headers });
}

/** Exchanges a one-time pairing code (from POST /auth/pair-code, run with the admin secret) for a device token. */
export async function pairDevice(code: string, name: string): Promise<void> {
  const res = await fetch(`${apiBase()}/auth/device`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, name }),
  });
  if (!res.ok) throw new Error("Pairing failed: " + (await res.text()));
  const { token } = (await res.json()) as { token: string };
  setDeviceToken(token);
}

interface RemoteDoc {
  collection: string;
  id: string;
  data: Record<string, unknown> | null;
  updatedAt: number;
  deleted: boolean;
  seq: number;
}

async function applyPulledDoc(doc: RemoteDoc, pendingOutbox: Map<string, { updatedAt: number }>): Promise<void> {
  const pending = pendingOutbox.get(`${doc.collection}/${doc.id}`) ?? null;
  if (shouldApplyPulledDoc(doc, pending)) {
    await applyRemoteDoc(doc.collection, doc.id, doc.data, doc.updatedAt, doc.deleted);
  }
}

export async function flushOutbox(): Promise<void> {
  if (!getDeviceToken()) return;
  let ops = await readOutbox();
  while (ops.length) {
    const batch = ops.slice(0, PUSH_BATCH);
    const res = await api("/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ops: batch.map(({ collection, id, data, updatedAt, deleted }) => ({ collection, id, data, updatedAt, deleted })),
      }),
    });
    if (!res.ok) return; // offline or server error; leave the outbox for next time
    const { rejected } = (await res.json()) as { rejected: RemoteDoc[] };
    for (const doc of rejected) await applyRemoteDoc(doc.collection, doc.id, doc.data, doc.updatedAt, doc.deleted);
    await removeOutboxOps(batch.map((op) => op.opId));
    ops = ops.slice(PUSH_BATCH);
  }
}

export async function pullOnce(): Promise<void> {
  if (!getDeviceToken()) return;
  const pendingOutbox = new Map((await readOutbox()).map((op) => [`${op.collection}/${op.id}`, { updatedAt: op.updatedAt }]));
  let since = getSeq();
  for (;;) {
    const res = await api(`/sync?since=${since}&limit=${PULL_LIMIT}`);
    if (!res.ok) return;
    const { docs, seq, more } = (await res.json()) as { docs: RemoteDoc[]; seq: number; more: boolean };
    for (const doc of docs) await applyPulledDoc(doc, pendingOutbox);
    since = seq;
    setSeq(seq);
    if (!more) break;
  }
}

export async function sync(): Promise<void> {
  await flushOutbox();
  await pullOnce();
}

let stopLoop: (() => void) | null = null;

/** Polls every 60 s while the page is visible; syncs on focus/online/a local write too. */
export function startSyncLoop(): () => void {
  stopLoop?.();
  let debounce: ReturnType<typeof setTimeout> | null = null;
  const runSoon = () => sync().catch(() => {});

  setLocalWriteHook(() => {
    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(runSoon, AFTER_WRITE_DEBOUNCE_MS);
  });

  const interval = setInterval(() => {
    if (document.visibilityState === "visible") runSoon();
  }, POLL_MS);

  const onVisible = () => {
    if (document.visibilityState === "visible") runSoon();
  };
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("focus", runSoon);
  window.addEventListener("online", runSoon);
  runSoon();

  stopLoop = () => {
    clearInterval(interval);
    if (debounce) clearTimeout(debounce);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("focus", runSoon);
    window.removeEventListener("online", runSoon);
    setLocalWriteHook(() => {});
    stopLoop = null;
  };
  return stopLoop;
}
