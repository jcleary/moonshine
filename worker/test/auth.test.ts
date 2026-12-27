import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import worker from "../src/index.js";

async function call(path: string, init?: RequestInit) {
  const ctx = createExecutionContext();
  return worker.fetch(new Request(`http://worker${path}`, init), env as never, ctx);
}

describe("device pairing", () => {
  it("rejects a pair-code request without the admin secret", async () => {
    const res = await call("/auth/pair-code", { method: "POST" });
    expect(res.status).toBe(401);
  });

  it("pairs a device and issues a usable bearer token", async () => {
    const codeRes = await call("/auth/pair-code", {
      method: "POST",
      headers: { Authorization: "Bearer test-admin-secret" },
    });
    expect(codeRes.status).toBe(200);
    const { code } = (await codeRes.json()) as { code: string };

    const pairRes = await call("/auth/device", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, name: "Test Mac" }),
    });
    expect(pairRes.status).toBe(200);
    const { token } = (await pairRes.json()) as { deviceId: string; token: string };
    expect(token).toBeTruthy();

    // a one-time code can't be reused
    const reuse = await call("/auth/device", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, name: "Test Mac" }),
    });
    expect(reuse.status).toBe(401);

    // the issued token authenticates a sync call
    const sync = await call("/sync?since=0", { headers: { Authorization: `Bearer ${token}` } });
    expect(sync.status).toBe(200);
  });

  it("rejects a sync call with no token or a bad one", async () => {
    expect((await call("/sync?since=0")).status).toBe(401);
    expect((await call("/sync?since=0", { headers: { Authorization: "Bearer nope" } })).status).toBe(401);
  });
});
