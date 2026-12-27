import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import worker from "../src/index.js";

describe("GET /health", () => {
  it("is public and ok", async () => {
    const ctx = createExecutionContext();
    const res = await worker.fetch(new Request("http://worker/health"), env as never, ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("carries a permissive CORS header, for the browser client", async () => {
    const ctx = createExecutionContext();
    const res = await worker.fetch(new Request("http://worker/health"), env as never, ctx);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });
});

describe("OPTIONS preflight", () => {
  it("is answered directly, with no auth required", async () => {
    const ctx = createExecutionContext();
    const res = await worker.fetch(new Request("http://worker/sync", { method: "OPTIONS" }), env as never, ctx);
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(res.headers.get("Access-Control-Allow-Headers")).toContain("Authorization");
  });
});
