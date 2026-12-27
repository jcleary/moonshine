import { beforeEach, describe, expect, it, vi } from "vitest";
import { archiveItem, respondInvite, retryPending } from "../src/features/briefing/actions.js";
import type { Day, DayItem } from "../src/features/briefing/shared.js";
import { db } from "../src/store/localdb.js";
import { api } from "../src/store/sync.js";

vi.mock("../src/store/sync.js", () => ({ api: vi.fn() }));

function jsonRes(ok: boolean, body: unknown = {}): Response {
  return { ok, json: async () => body } as Response;
}

function item(over: Partial<DayItem>): DayItem {
  return { id: "i1", title: "x", detail: "", tag: "", source: "work", status: "", ...over };
}

async function putDay(day: Omit<Day, "id"> & { id: string }): Promise<void> {
  await db.doc(`days/${day.id}`).set(day);
}

describe("archiveItem", () => {
  beforeEach(() => vi.mocked(api).mockReset());

  it("archives a Gmail thread and clears pending on success", async () => {
    await putDay({ id: "d1", date: "2026-01-01", generatedAt: "", items: [item({ id: "i1", threadIds: ["t1"] })] });
    vi.mocked(api).mockResolvedValue(jsonRes(true));
    await archiveItem("d1", item({ id: "i1", threadIds: ["t1"] }), false);
    const [path, init] = vi.mocked(api).mock.calls[0]!;
    expect(path).toBe("/mail/archive");
    expect(JSON.parse(init!.body as string)).toEqual({ accountKey: "work", ids: ["t1"], undo: false });
    const snap = await db.doc("days/d1").get();
    const saved = (snap.data() as unknown as Day).items[0]!;
    expect(saved.status).toBe("archived");
    expect(saved.pending).toBeUndefined();
  });

  it("leaves the item pending when the call fails, for a later retry", async () => {
    await putDay({ id: "d2", date: "2026-01-01", generatedAt: "", items: [item({ id: "i1", threadIds: ["t1"] })] });
    vi.mocked(api).mockResolvedValue(jsonRes(false, { error: "rate limited" }));
    await archiveItem("d2", item({ id: "i1", threadIds: ["t1"] }), false);
    const snap = await db.doc("days/d2").get();
    const saved = (snap.data() as unknown as Day).items[0]!;
    expect(saved.pending).toBe("archive");
    expect(saved.status).toBe("");
  });
});

describe("respondInvite", () => {
  beforeEach(() => vi.mocked(api).mockReset());

  it("responds, then best-effort archives the invite email, and marks the item archived", async () => {
    const invite = { cal: "work", eventId: "e1", when: "Mon 10am" };
    await putDay({ id: "d3", date: "2026-01-01", generatedAt: "", items: [item({ id: "i1", invite, threadIds: ["t1"] })] });
    vi.mocked(api).mockResolvedValue(jsonRes(true));
    await respondInvite("d3", item({ id: "i1", invite, threadIds: ["t1"] }), "accepted");
    expect(vi.mocked(api)).toHaveBeenCalledTimes(2);
    const [respondPath] = vi.mocked(api).mock.calls[0]!;
    const [archivePath] = vi.mocked(api).mock.calls[1]!;
    expect(respondPath).toBe("/calendar/respond");
    expect(archivePath).toBe("/mail/archive");
    const snap = await db.doc("days/d3").get();
    const saved = (snap.data() as unknown as Day).items[0]!;
    expect(saved.status).toBe("archived");
    expect(saved.invite?.response).toBe("accepted");
  });

  it("marks the item done, not archived, when there's no email to archive", async () => {
    const invite = { cal: "work", eventId: "e1", when: "Mon 10am" };
    await putDay({ id: "d4", date: "2026-01-01", generatedAt: "", items: [item({ id: "i1", invite })] });
    vi.mocked(api).mockResolvedValue(jsonRes(true));
    await respondInvite("d4", item({ id: "i1", invite }), "declined");
    expect(vi.mocked(api)).toHaveBeenCalledTimes(1);
    const snap = await db.doc("days/d4").get();
    expect((snap.data() as unknown as Day).items[0]!.status).toBe("done");
  });

  it("leaves the item pending with the response, not the email outcome, when the response call fails", async () => {
    const invite = { cal: "work", eventId: "e1", when: "Mon 10am" };
    await putDay({ id: "d5", date: "2026-01-01", generatedAt: "", items: [item({ id: "i1", invite })] });
    vi.mocked(api).mockResolvedValue(jsonRes(false, { error: "nope" }));
    await respondInvite("d5", item({ id: "i1", invite }), "tentative");
    expect(vi.mocked(api)).toHaveBeenCalledTimes(1);
    const snap = await db.doc("days/d5").get();
    expect((snap.data() as unknown as Day).items[0]!.pending).toBe("tentative");
  });
});

describe("retryPending", () => {
  it("retries an item left pending from a prior failed archive", async () => {
    await putDay({ id: "d6", date: "2026-01-01", generatedAt: "", items: [item({ id: "i1", threadIds: ["t1"], pending: "archive" })] });
    vi.mocked(api).mockReset().mockResolvedValue(jsonRes(true));
    const snap = await db.doc("days/d6").get();
    await retryPending([{ id: "d6", ...(snap.data() as unknown as Omit<Day, "id">) }]);
    const after = await db.doc("days/d6").get();
    expect((after.data() as unknown as Day).items[0]!.status).toBe("archived");
  });
});
