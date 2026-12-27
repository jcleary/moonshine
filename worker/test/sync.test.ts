import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import worker from "../src/index.js";
import type { Env } from "../src/index.js";

async function call(path: string, init?: RequestInit) {
  const ctx = createExecutionContext();
  return worker.fetch(new Request(`http://worker${path}`, init), env as never, ctx);
}

let token: string;

beforeAll(async () => {
  const codeRes = await call("/auth/pair-code", {
    method: "POST",
    headers: { Authorization: "Bearer test-admin-secret" },
  });
  const { code } = (await codeRes.json()) as { code: string };
  const pairRes = await call("/auth/device", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, name: "Test Mac" }),
  });
  ({ token } = (await pairRes.json()) as { token: string });
});

function authed(init: RequestInit = {}): RequestInit {
  return { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } };
}

describe("POST /sync (push)", () => {
  it("accepts a new doc and returns it on pull", async () => {
    const push = await call(
      "/sync",
      authed({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ops: [{ collection: "todos", id: "t1", data: { text: "a" }, updatedAt: 100 }] }),
      }),
    );
    expect(push.status).toBe(200);
    const pushBody = (await push.json()) as { accepted: unknown[]; rejected: unknown[] };
    expect(pushBody.accepted).toEqual([{ collection: "todos", id: "t1" }]);
    expect(pushBody.rejected).toEqual([]);

    const pull = await call("/sync?since=0", authed());
    const pullBody = (await pull.json()) as { docs: Array<Record<string, unknown>> };
    const doc = pullBody.docs.find((d) => d.id === "t1");
    expect(doc).toMatchObject({ collection: "todos", id: "t1", data: { text: "a" }, deleted: false });
  });

  it("last write wins: an older write for the same doc is rejected", async () => {
    await call(
      "/sync",
      authed({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ops: [{ collection: "todos", id: "t2", data: { text: "new" }, updatedAt: 200 }] }),
      }),
    );
    const push = await call(
      "/sync",
      authed({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ops: [{ collection: "todos", id: "t2", data: { text: "old" }, updatedAt: 50 }] }),
      }),
    );
    const body = (await push.json()) as { accepted: unknown[]; rejected: Array<Record<string, unknown>> };
    expect(body.accepted).toEqual([]);
    expect(body.rejected).toHaveLength(1);
    expect(body.rejected[0]).toMatchObject({ id: "t2", data: { text: "new" }, updatedAt: 200 });
  });

  it("an equal updatedAt is accepted (idempotent retry)", async () => {
    const first = await call(
      "/sync",
      authed({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ops: [{ collection: "todos", id: "t3", data: { n: 1 }, updatedAt: 300 }] }),
      }),
    );
    expect(((await first.json()) as { accepted: unknown[] }).accepted).toHaveLength(1);

    const retry = await call(
      "/sync",
      authed({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ops: [{ collection: "todos", id: "t3", data: { n: 1 }, updatedAt: 300 }] }),
      }),
    );
    expect(((await retry.json()) as { accepted: unknown[] }).accepted).toHaveLength(1);
  });

  it("a delete is a tombstone: data is cleared but the doc, and a later undo, still work", async () => {
    await call(
      "/sync",
      authed({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ops: [{ collection: "todos", id: "t4", data: { text: "a" }, updatedAt: 100 }] }),
      }),
    );
    const del = await call(
      "/sync",
      authed({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ops: [{ collection: "todos", id: "t4", data: null, updatedAt: 200, deleted: true }] }),
      }),
    );
    expect(((await del.json()) as { accepted: unknown[] }).accepted).toHaveLength(1);

    const pull = await call("/sync?since=0", authed());
    const doc = ((await pull.json()) as { docs: Array<Record<string, unknown>> }).docs.find((d) => d.id === "t4");
    expect(doc).toMatchObject({ deleted: true, data: null });

    // an older "undo" (un-delete) loses to the newer tombstone
    const undo = await call(
      "/sync",
      authed({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ops: [{ collection: "todos", id: "t4", data: { text: "a" }, updatedAt: 150 }] }),
      }),
    );
    expect(((await undo.json()) as { accepted: unknown[] }).accepted).toEqual([]);
  });
});

describe("GET /sync (pull)", () => {
  it("paginates with `more` and a resumable seq", async () => {
    const ops = Array.from({ length: 3 }, (_, i) => ({
      collection: "probe",
      id: `p${i}`,
      data: { i },
      updatedAt: 1000 + i,
    }));
    await call(
      "/sync",
      authed({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ops }),
      }),
    );
    const page1 = (await (await call("/sync?since=0&limit=2", authed())).json()) as {
      docs: unknown[];
      seq: number;
      more: boolean;
    };
    expect(page1.docs).toHaveLength(2);
    expect(page1.more).toBe(true);

    const page2 = (await (await call(`/sync?since=${page1.seq}&limit=2`, authed())).json()) as { docs: unknown[] };
    expect(page2.docs.length).toBeGreaterThanOrEqual(1);
  });

  it("an empty pull (already up to date) reads at most 2 rows", async () => {
    const current = (await (await call("/sync?since=0", authed())).json()) as { seq: number };
    const result = await (env as unknown as Env).DB.prepare(
      "SELECT collection, id, data, updated_at, deleted, seq FROM docs WHERE seq > ? ORDER BY seq LIMIT ?",
    )
      .bind(current.seq, 500)
      .all();
    expect(result.results).toHaveLength(0);
    expect(result.meta.rows_read).toBeLessThanOrEqual(2);
  });
});
