import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { handleRespondInvite } from "../src/calendar.js";
import type { ComposioClient, ComposioResult } from "../src/composio.js";
import type { Env } from "../src/calendar.js";

const testEnv = env as unknown as Env;

beforeAll(async () => {
  const config = {
    owner: { name: "Alex Example", timezone: "Europe/London" },
    accounts: [
      { key: "work", label: "Work", provider: "gmail", email: "alex@example.com", composio: { mail: "conn-gmail-1", calendar: "conn-gmail-1" }, calendarId: "primary" },
      { key: "biz", label: "Biz", provider: "outlook", email: "alex@biz.example.com", composio: { mail: "conn-outlook-1", calendar: "conn-outlook-1" } },
    ],
  };
  await testEnv.DB.prepare("INSERT INTO docs (collection, id, data, updated_at, deleted, seq) VALUES ('settings', 'config', ?, 0, 0, 1)")
    .bind(JSON.stringify(config))
    .run();
});

function req(body: unknown): Request {
  return new Request("http://worker/calendar/respond", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

function fakeExecute(result: ComposioResult): ComposioClient {
  return vi.fn().mockResolvedValue(result);
}

describe("handleRespondInvite", () => {
  it("patches a Google Calendar event with the rsvp response", async () => {
    const execute = fakeExecute({ successful: true, data: {}, error: null });
    const res = await handleRespondInvite(req({ accountKey: "work", eventId: "e1", response: "accepted" }), testEnv, execute);
    expect(res.status).toBe(200);
    expect(execute).toHaveBeenCalledWith("GOOGLECALENDAR_PATCH_EVENT", "conn-gmail-1", { calendar_id: "primary", event_id: "e1", rsvp_response: "accepted" }, testEnv);
  });

  it("accepts an Outlook invite", async () => {
    const execute = fakeExecute({ successful: true, data: {}, error: null });
    await handleRespondInvite(req({ accountKey: "biz", eventId: "e1", response: "accepted" }), testEnv, execute);
    expect(execute).toHaveBeenCalledWith("OUTLOOK_ACCEPT_EVENT", "conn-outlook-1", { event_id: "e1", response_type: "accept" }, testEnv);
  });

  it("tentatively accepts an Outlook invite", async () => {
    const execute = fakeExecute({ successful: true, data: {}, error: null });
    await handleRespondInvite(req({ accountKey: "biz", eventId: "e1", response: "tentative" }), testEnv, execute);
    expect(execute).toHaveBeenCalledWith("OUTLOOK_ACCEPT_EVENT", "conn-outlook-1", { event_id: "e1", response_type: "tentative" }, testEnv);
  });

  it("declines an Outlook invite with the dedicated decline tool", async () => {
    const execute = fakeExecute({ successful: true, data: {}, error: null });
    await handleRespondInvite(req({ accountKey: "biz", eventId: "e1", response: "declined" }), testEnv, execute);
    expect(execute).toHaveBeenCalledWith("OUTLOOK_DECLINE_EVENT", "conn-outlook-1", { event_id: "e1" }, testEnv);
  });

  it("fails when Composio doesn't confirm the response", async () => {
    const execute = fakeExecute({ successful: false, data: {}, error: "calendar unreachable" });
    const res = await handleRespondInvite(req({ accountKey: "work", eventId: "e1", response: "accepted" }), testEnv, execute);
    expect(res.status).toBe(502);
  });

  it("rejects an invalid response value", async () => {
    const execute = fakeExecute({ successful: true, data: {}, error: null });
    const res = await handleRespondInvite(req({ accountKey: "work", eventId: "e1", response: "maybe" }), testEnv, execute);
    expect(res.status).toBe(400);
  });
});
