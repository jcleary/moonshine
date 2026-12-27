import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { handleMcp } from "../src/mcp.js";
import type { Env } from "../src/mcp.js";

const testEnv = env as unknown as Env;

beforeAll(async () => {
  const config = { owner: { name: "Alex Example", timezone: "Europe/London" }, accounts: [] };
  await testEnv.DB.prepare("INSERT INTO docs (collection, id, data, updated_at, deleted, seq) VALUES ('settings', 'config', ?, 0, 0, 1)")
    .bind(JSON.stringify(config))
    .run();
});

const MCP_HEADERS = { "mcp-protocol-version": "2025-11-25", "content-type": "application/json", accept: "application/json, text/event-stream" };

async function callTool(name: string, args: Record<string, unknown>): Promise<{ value: unknown; isError?: boolean }> {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
  const res = await handleMcp(new Request("http://worker/mcp", { method: "POST", headers: MCP_HEADERS, body }), testEnv);
  const json = (await res.json()) as { result?: { content: { text: string }[]; isError?: boolean }; error?: unknown };
  if (!json.result) throw new Error(`MCP error: ${JSON.stringify(json.error)}`);
  return { value: JSON.parse(json.result.content[0]!.text), isError: json.result.isError };
}

describe("get_config", () => {
  it("returns settings/config", async () => {
    const { value } = await callTool("get_config", {});
    expect(value).toMatchObject({ owner: { name: "Alex Example" } });
  });
});

describe("get_doc / put_doc / list_docs", () => {
  it("round-trips a days/ document", async () => {
    const { value: written } = await callTool("put_doc", { path: "days/2026-01-05", data: { date: "2026-01-05", items: [] }, updated_at: 100 });
    expect(written).toEqual({ written: true });

    const { value: read } = await callTool("get_doc", { path: "days/2026-01-05" });
    expect(read).toEqual({ date: "2026-01-05", items: [] });
  });

  it("refuses a path outside days/ and todos/", async () => {
    const { value, isError } = await callTool("put_doc", { path: "settings/config", data: { x: 1 } });
    expect(isError).toBe(true);
    expect(value).toMatchObject({ error: expect.any(String) });
  });

  it("is last-write-wins: an older write doesn't overwrite a newer one", async () => {
    await callTool("put_doc", { path: "todos/t1", data: { text: "first", done: false }, updated_at: 200 });
    await callTool("put_doc", { path: "todos/t1", data: { text: "stale", done: false }, updated_at: 50 });
    const { value } = await callTool("get_doc", { path: "todos/t1" });
    expect(value).toMatchObject({ text: "first" });
  });

  it("lists documents in a collection", async () => {
    await callTool("put_doc", { path: "todos/t2", data: { text: "second", done: false }, updated_at: 300 });
    const { value } = (await callTool("list_docs", { collection: "todos" })) as { value: { id: string }[] };
    const ids = (value as { id: string }[]).map((d) => d.id);
    expect(ids).toEqual(expect.arrayContaining(["t1", "t2"]));
  });

  it("returns null for a document that doesn't exist", async () => {
    const { value } = await callTool("get_doc", { path: "days/2099-01-01" });
    expect(value).toBeNull();
  });
});
