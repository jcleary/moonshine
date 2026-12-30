// The sync engine: flushes the local outbox to the Worker, then pulls new
// docs, per docs/DATA_MODEL.md "Sync protocol". The bearer token is
// device-only, security-sensitive state: localStorage in a browser, the
// OS Keychain (via a Rust `keyring` command) inside the desktop app
// (CLAUDE.md "Per-device bearer tokens ... stored in the OS keychain").
// The sync cursor isn't sensitive, so it stays in localStorage everywhere.
import { isTauri } from "@tauri-apps/api/core";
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

interface TokenBackend {
  get(): Promise<string | null>;
  set(token: string): Promise<void>;
}

const localStorageTokenBackend: TokenBackend = {
  async get() {
    return localStorage.getItem(TOKEN_KEY);
  },
  async set(token) {
    localStorage.setItem(TOKEN_KEY, token);
  },
};

let tokenBackendPromise: Promise<TokenBackend> | null = null;
function getTokenBackend(): Promise<TokenBackend> {
  if (!tokenBackendPromise) {
    tokenBackendPromise = isTauri() ? import("./keychain.js").then((m) => m.keychainTokenBackend) : Promise.resolve(localStorageTokenBackend);
  }
  return tokenBackendPromise;
}

export async function getDeviceToken(): Promise<string | null> {
  return (await getTokenBackend()).get();
}

async function setDeviceToken(token: string): Promise<void> {
  await (await getTokenBackend()).set(token);
}

function getSeq(): number {
  return Number(localStorage.getItem(SEQ_KEY) ?? "0") || 0;
}

function setSeq(seq: number): void {
  localStorage.setItem(SEQ_KEY, String(seq));
}

export async function api(path: string, init?: RequestInit): Promise<Response> {
  const token = await getDeviceToken();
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
  await setDeviceToken(token);
}

interface RemoteDoc {
  collection: string;
  id: string;
  data: Record<string, unknown> | null;
  updatedAt: number;
  deleted: boolean;
  seq: number;
}

// Checked against the live local doc, not a snapshot taken at the start of
// pullOnce(): a concurrent write (e.g. retryPending(), running off the same
// "online" event as this sync()) can queue newer outbox ops while this
// pull's own request is in flight. A snapshot taken before that would miss
// them and let this pull clobber them with the server's older copy.
async function applyPulledDoc(doc: RemoteDoc): Promise<void> {
  const local = getLocalDoc(doc.collection, doc.id);
  if (shouldApplyPulledDoc(doc, local ? { updatedAt: local.updatedAt } : null)) {
    await applyRemoteDoc(doc.collection, doc.id, doc.data, doc.updatedAt, doc.deleted);
  }
}

export async function flushOutbox(): Promise<void> {
  if (!(await getDeviceToken())) return;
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
  if (!(await getDeviceToken())) return;
  let since = getSeq();
  for (;;) {
    const res = await api(`/sync?since=${since}&limit=${PULL_LIMIT}`);
    if (!res.ok) return;
    const { docs, seq, more } = (await res.json()) as { docs: RemoteDoc[]; seq: number; more: boolean };
    for (const doc of docs) await applyPulledDoc(doc);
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
