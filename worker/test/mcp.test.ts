import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { handleMcp } from "../src/mcp.js";
import type { Env } from "../src/mcp.js";
import type { ComposioClient, ComposioResult } from "../src/composio.js";

const testEnv = env as unknown as Env;

beforeAll(async () => {
  const config = {
    owner: { name: "Alex Example", timezone: "Europe/London" },
    accounts: [{ key: "work", label: "Work", provider: "gmail", email: "alex@example.com", composio: { mail: "conn-gmail-1", calendar: "conn-gmail-1" } }],
  };
  await testEnv.DB.prepare("INSERT INTO docs (collection, id, data, updated_at, deleted, seq) VALUES ('settings', 'config', ?, 0, 0, 1)")
    .bind(JSON.stringify(config))
    .run();
});

const MCP_HEADERS = { "mcp-protocol-version": "2025-11-25", "content-type": "application/json", accept: "application/json, text/event-stream" };

const noExecute: ComposioClient = vi.fn(async () => {
  throw new Error("execute should not be called by this test");
});

async function callTool(name: string, args: Record<string, unknown>, execute: ComposioClient = noExecute): Promise<{ value: unknown; isError?: boolean }> {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
  const res = await handleMcp(new Request("http://worker/mcp", { method: "POST", headers: MCP_HEADERS, body }), testEnv, execute);
  const json = (await res.json()) as { result?: { content: { text: string }[]; isError?: boolean }; error?: unknown };
  if (!json.result) throw new Error(`MCP error: ${JSON.stringify(json.error)}`);
  return { value: JSON.parse(json.result.content[0]!.text), isError: json.result.isError };
}

function ok(data: unknown): ComposioResult {
  return { successful: true, data, error: null };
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

describe("list_inbox", () => {
  it("returns inbox mail received since the given time, across every configured account", async () => {
    const execute: ComposioClient = vi.fn(async () =>
      ok({
        messages: [
          { threadId: "t1", messageId: "m1", subject: "Old", sender: "a@example.com", messageText: "old one", messageTimestamp: "2026-01-01T00:00:00Z", display_url: "https://mail.example/1" },
          { threadId: "t2", messageId: "m2", subject: "New", sender: "b@example.com", messageText: "new one", messageTimestamp: "2026-01-05T09:00:00Z", display_url: "https://mail.example/2" },
        ],
      }),
    );
    const { value } = await callTool("list_inbox", { since: "2026-01-03T00:00:00Z" }, execute);
    expect(value).toEqual([{ accountKey: "work", provider: "gmail", id: "t2", messageId: "m2", subject: "New", from: "b@example.com", snippet: "new one", receivedAt: "2026-01-05T09:00:00Z", link: "https://mail.example/2" }]);
  });

  it("rejects an invalid since value", async () => {
    const { value, isError } = await callTool("list_inbox", { since: "not a date" });
    expect(isError).toBe(true);
    expect(value).toMatchObject({ error: expect.any(String) });
  });

  it("uses a raw gmailQuery instead of the default window, ignoring the since filter", async () => {
    const execute: ComposioClient = vi.fn(async (toolSlug, _account, args) => {
      expect(toolSlug).toBe("GMAIL_FETCH_EMAILS");
      expect((args as { query: string }).query).toBe("from:chat-noreply@google.com -in:inbox");
      return ok({ messages: [{ threadId: "t1", subject: "Mentioned you", sender: "chat-noreply@google.com", messageTimestamp: "2020-01-01T00:00:00Z" }] });
    });
    const { value } = await callTool("list_inbox", { since: "2026-01-03T00:00:00Z", gmailQuery: "from:chat-noreply@google.com -in:inbox" }, execute);
    expect(value).toMatchObject([{ subject: "Mentioned you" }]);
  });
});

describe("list_invites", () => {
  it("returns every calendar event with its response status, not just ones needing a reply", async () => {
    const execute: ComposioClient = vi.fn(async () =>
      ok({
        items: [
          { id: "e1", summary: "Needs a reply", start: { dateTime: "2026-01-05T09:00:00Z" }, end: { dateTime: "2026-01-05T09:30:00Z" }, attendees: [{ self: true, responseStatus: "needsAction" }] },
          { id: "e2", summary: "Already accepted", start: { dateTime: "2026-01-05T10:00:00Z" }, end: { dateTime: "2026-01-05T10:30:00Z" }, attendees: [{ self: true, responseStatus: "accepted" }] },
          { id: "e3", summary: "Cancelled", status: "cancelled", start: { dateTime: "2026-01-05T11:00:00Z" }, end: { dateTime: "2026-01-05T11:30:00Z" } },
        ],
      }),
    );
    const { value } = (await callTool("list_invites", { days: 7 }, execute)) as { value: { title: string; responseStatus: string }[] };
    expect(value).toEqual([
      { accountKey: "work", calendarId: "primary", eventId: "e1", title: "Needs a reply", start: "2026-01-05T09:00:00Z", end: "2026-01-05T09:30:00Z", responseStatus: "needsAction" },
      { accountKey: "work", calendarId: "primary", eventId: "e2", title: "Already accepted", start: "2026-01-05T10:00:00Z", end: "2026-01-05T10:30:00Z", responseStatus: "accepted" },
    ]);
  });
});
