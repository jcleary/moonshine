import { describe, expect, it } from "vitest";
import { type Day, openCount, setItemStatus } from "../src/features/briefing/shared.js";
import { db } from "../src/store/localdb.js";

const day: Day = {
  id: "2026-12-27",
  date: "2026-12-27",
  generatedAt: new Date().toISOString(),
  items: [
    { id: "a", title: "a", detail: "", tag: "FYI", source: "gmail", status: "" },
    { id: "b", title: "b", detail: "", tag: "FYI", source: "gmail", status: "done" },
  ],
};

describe("openCount", () => {
  it("counts items with no status", () => {
    expect(openCount(day)).toBe(1);
  });
});

describe("setItemStatus", () => {
  it("updates only the matching item and leaves the rest untouched", async () => {
    await db.doc(`days/${day.id}`).set(day);
    await setItemStatus(day.id, "a", "done");
    const snap = await db.doc(`days/${day.id}`).get();
    const saved = snap.data() as unknown as Day;
    expect(saved.items.find((i) => i.id === "a")?.status).toBe("done");
    expect(saved.items.find((i) => i.id === "b")?.status).toBe("done");
  });

  it("does nothing for a day that doesn't exist", async () => {
    await setItemStatus("no-such-day", "a", "done");
    const snap = await db.doc("days/no-such-day").get();
    expect(snap.exists).toBe(false);
  });
});
