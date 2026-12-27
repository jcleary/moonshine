import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { handleArchiveEmail } from "../src/mail.js";
import type { ComposioClient, ComposioResult } from "../src/composio.js";
import type { Env } from "../src/mail.js";

const testEnv = env as unknown as Env;

beforeAll(async () => {
  const config = {
    owner: { name: "Alex Example", timezone: "Europe/London" },
    accounts: [
      { key: "work", label: "Work", provider: "gmail", email: "alex@example.com", composio: { mail: "conn-gmail-1", calendar: "conn-gmail-1" } },
      { key: "biz", label: "Biz", provider: "outlook", email: "alex@biz.example.com", composio: { mail: "conn-outlook-1", calendar: "conn-outlook-1" } },
    ],
  };
  await testEnv.DB.prepare("INSERT INTO docs (collection, id, data, updated_at, deleted, seq) VALUES ('settings', 'config', ?, 0, 0, 1)")
    .bind(JSON.stringify(config))
    .run();
});

function req(body: unknown): Request {
  return new Request("http://worker/mail/archive", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

function fakeExecute(result: ComposioResult): ComposioClient {
  return vi.fn().mockResolvedValue(result);
}

describe("handleArchiveEmail", () => {
  it("removes INBOX from a Gmail thread", async () => {
    const execute = fakeExecute({ successful: true, data: {}, error: null });
    const res = await handleArchiveEmail(req({ accountKey: "work", ids: ["t1"] }), testEnv, execute);
    expect(res.status).toBe(200);
    expect(execute).toHaveBeenCalledWith("GMAIL_MODIFY_THREAD_LABELS", "conn-gmail-1", { thread_id: "t1", remove_label_ids: ["INBOX"] }, testEnv);
  });

  it("adds INBOX back on undo", async () => {
    const execute = fakeExecute({ successful: true, data: {}, error: null });
    await handleArchiveEmail(req({ accountKey: "work", ids: ["t1"], undo: true }), testEnv, execute);
    expect(execute).toHaveBeenCalledWith("GMAIL_MODIFY_THREAD_LABELS", "conn-gmail-1", { thread_id: "t1", add_label_ids: ["INBOX"] }, testEnv);
  });

  it("moves an Outlook message to the archive folder", async () => {
    const execute = fakeExecute({ successful: true, data: {}, error: null });
    const res = await handleArchiveEmail(req({ accountKey: "biz", ids: ["m1"] }), testEnv, execute);
    expect(res.status).toBe(200);
    expect(execute).toHaveBeenCalledWith("OUTLOOK_MOVE_MESSAGE", "conn-outlook-1", { message_id: "m1", destination_id: "archive" }, testEnv);
  });

  it("treats an Outlook undo as a no-op, since a moved message gets a new id", async () => {
    const execute = fakeExecute({ successful: true, data: {}, error: null });
    const res = await handleArchiveEmail(req({ accountKey: "biz", ids: ["m1"], undo: true }), testEnv, execute);
    expect(res.status).toBe(200);
    expect(execute).not.toHaveBeenCalled();
  });

  it("counts a 'not found' thread as already done", async () => {
    const execute = fakeExecute({ successful: false, data: { message: "Resource not found" }, error: "Resource not found" });
    const res = await handleArchiveEmail(req({ accountKey: "work", ids: ["gone"] }), testEnv, execute);
    expect(res.status).toBe(200);
    expect((await res.json()) as { ok: boolean }).toEqual({ ok: true });
  });

  it("fails on a real error", async () => {
    const execute = fakeExecute({ successful: false, data: {}, error: "rate limited" });
    const res = await handleArchiveEmail(req({ accountKey: "work", ids: ["t1"] }), testEnv, execute);
    expect(res.status).toBe(502);
  });

  it("rejects an unknown account", async () => {
    const execute = fakeExecute({ successful: true, data: {}, error: null });
    const res = await handleArchiveEmail(req({ accountKey: "nope", ids: ["t1"] }), testEnv, execute);
    expect(res.status).toBe(400);
  });

  it("rejects a request with no ids", async () => {
    const execute = fakeExecute({ successful: true, data: {}, error: null });
    const res = await handleArchiveEmail(req({ accountKey: "work", ids: [] }), testEnv, execute);
    expect(res.status).toBe(400);
  });
});
