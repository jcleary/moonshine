import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { handleTodaysMeetings } from "../src/meetings.js";
import type { ComposioClient, ComposioResult } from "../src/composio.js";
import type { Env } from "../src/meetings.js";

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

function googleResult(items: unknown[]): ComposioResult {
  return { successful: true, data: { items }, error: null };
}
function outlookResult(value: unknown[]): ComposioResult {
  return { successful: true, data: { value }, error: null };
}

describe("handleTodaysMeetings", () => {
  it("merges, filters and sorts events from every configured calendar", async () => {
    const execute: ComposioClient = vi.fn(async (toolSlug) => {
      if (toolSlug === "GOOGLECALENDAR_EVENTS_LIST") {
        return googleResult([
          { summary: "Standup", start: { dateTime: "2026-01-05T09:00:00Z" }, end: { dateTime: "2026-01-05T09:15:00Z" } },
          { summary: "Cancelled sync", status: "cancelled", start: { dateTime: "2026-01-05T10:00:00Z" }, end: { dateTime: "2026-01-05T10:30:00Z" } },
          { summary: "Focus block", transparency: "transparent", start: { dateTime: "2026-01-05T11:00:00Z" }, end: { dateTime: "2026-01-05T12:00:00Z" } },
          { summary: "All day", start: {}, end: {} },
          { summary: "Declined", start: { dateTime: "2026-01-05T13:00:00Z" }, end: { dateTime: "2026-01-05T13:30:00Z" }, attendees: [{ self: true, responseStatus: "declined" }] },
        ]);
      }
      return outlookResult([
        { subject: "Client call", start: { dateTime: "2026-01-05T08:00:00" }, end: { dateTime: "2026-01-05T08:30:00" } },
        { subject: "Out of office note", isAllDay: true, start: { dateTime: "2026-01-05T00:00:00" }, end: { dateTime: "2026-01-06T00:00:00" } },
        { subject: "Declined invite", start: { dateTime: "2026-01-05T14:00:00" }, end: { dateTime: "2026-01-05T14:30:00" }, responseStatus: { response: "declined" } },
      ]);
    });

    const res = await handleTodaysMeetings(new Request("http://worker/calendar/today"), testEnv, execute);
    expect(res.status).toBe(200);
    const { meetings } = (await res.json()) as { meetings: { title: string; cal: string }[] };
    expect(meetings.map((m) => m.title)).toEqual(["Client call", "Standup"]);
    expect(meetings.map((m) => m.cal)).toEqual(["biz", "work"]);
  });

  it("deduplicates the same title and start time across accounts", async () => {
    const execute: ComposioClient = vi.fn(async (toolSlug) =>
      toolSlug === "GOOGLECALENDAR_EVENTS_LIST"
        ? googleResult([{ summary: "Shared meeting", start: { dateTime: "2026-01-05T09:00:00Z" }, end: { dateTime: "2026-01-05T09:30:00Z" } }])
        : outlookResult([{ subject: "Shared meeting", start: { dateTime: "2026-01-05T09:00:00" }, end: { dateTime: "2026-01-05T09:30:00" } }]),
    );
    const res = await handleTodaysMeetings(new Request("http://worker/calendar/today"), testEnv, execute);
    const { meetings } = (await res.json()) as { meetings: unknown[] };
    expect(meetings).toHaveLength(1);
  });
});
