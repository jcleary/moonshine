import { describe, expect, it } from "vitest";
import { atTime } from "../src/shared/date.js";
import { commitGroup, companiesFromCrm, editSession, groups, nudgeStart, running, type Company, type Session } from "../src/features/timer/shared.js";
import type { CrmNode } from "../src/features/people/shared.js";
import { db } from "../src/store/localdb.js";

function session(over: Partial<Session>): Session {
  return { id: "s1", company: "Client A", companyId: "c1", date: "2026-01-05", start: 1000, end: 2000, note: "", logged: false, stopReason: "", ...over };
}

function crmCompany(over: Partial<CrmNode>): CrmNode {
  return { id: "c1", type: "company", name: "Client A", createdAt: 0, updatedAt: 0, ...over };
}

describe("companiesFromCrm", () => {
  it("keeps only companies with onTimer checked, sorted by name", () => {
    const nodes: CrmNode[] = [
      crmCompany({ id: "b", name: "Beta Ltd", onTimer: true, hourlyRate: 80 }),
      crmCompany({ id: "a", name: "Acme", onTimer: true, hourlyRate: null }),
      crmCompany({ id: "c", name: "Not tracked", onTimer: false }),
      { id: "p", type: "person", name: "Jane", createdAt: 0, updatedAt: 0, onTimer: true } as CrmNode,
    ];
    expect(companiesFromCrm(nodes)).toEqual([
      { id: "a", name: "Acme", hourlyRate: null },
      { id: "b", name: "Beta Ltd", hourlyRate: 80 },
    ]);
  });
});

describe("running", () => {
  it("is the most recent session with no end", () => {
    const sessions = [session({ id: "a", start: 1, end: 2 }), session({ id: "b", start: 5, end: null }), session({ id: "c", start: 3, end: null })];
    expect(running(sessions)!.id).toBe("b");
  });
  it("is null when every session has ended", () => {
    expect(running([session({})])).toBeNull();
  });
});

describe("groups", () => {
  it("aggregates unlogged, ended sessions by company for one day, skipping other days and logged/running ones", () => {
    const sessions = [
      session({ id: "a", companyId: "c1", company: "Client A", start: 0, end: 3600000, date: "2026-01-05" }),
      session({ id: "b", companyId: "c1", company: "Client A", start: 3600000, end: 5400000, date: "2026-01-05", note: "report" }),
      session({ id: "c", companyId: "c2", company: "Client B", start: 0, end: 1800000, date: "2026-01-05" }),
      session({ id: "logged", companyId: "c1", date: "2026-01-05", logged: true }),
      session({ id: "running", companyId: "c1", date: "2026-01-05", end: null }),
      session({ id: "other-day", companyId: "c1", date: "2026-01-06" }),
    ];
    const gs = groups(sessions, "2026-01-05");
    expect(gs).toHaveLength(2);
    const a = gs.find((g) => g.companyId === "c1")!;
    expect(a.ms).toBe(3600000 + 1800000);
    expect(a.notes).toEqual(["report"]);
  });
});

describe("nudgeStart", () => {
  it("moves the running session's start earlier for a positive minute value", async () => {
    const now = Date.now();
    const r = session({ id: "nudge-1", start: now - 20 * 60000, end: null });
    await db.doc("sessions/nudge-1").set({ ...r, id: undefined });
    await nudgeStart([r], 5);
    const snap = await db.doc("sessions/nudge-1").get();
    expect(snap.data().start).toBe(r.start - 5 * 60000);
  });
  it("refuses to remove more time than the timer has run", async () => {
    const now = Date.now();
    const r = session({ id: "nudge-2", start: now - 60000, end: null });
    const msg = await nudgeStart([r], -15);
    expect(msg).toMatch(/can.t remove/i);
  });
});

describe("editSession", () => {
  const companies: Company[] = [{ id: "c1", name: "Client A", hourlyRate: null }];
  it("rejects an end before start", async () => {
    const s = session({ id: "edit-1", start: atTime("2026-01-05", "09:00"), end: atTime("2026-01-05", "17:00") });
    const msg = await editSession(companies, [s], "edit-1", "end", "00:00");
    expect(msg).toMatch(/after start/);
  });
  it("updates the note", async () => {
    await db.doc("sessions/edit-2").set({ ...session({ id: "edit-2" }), id: undefined });
    const s = session({ id: "edit-2" });
    await editSession(companies, [s], "edit-2", "note", "wrote the report");
    const snap = await db.doc("sessions/edit-2").get();
    expect(snap.data().note).toBe("wrote the report");
  });
  it("does nothing to an already-logged session", async () => {
    const s = session({ id: "edit-3", logged: true });
    await editSession(companies, [s], "edit-3", "note", "should not apply");
    const snap = await db.doc("sessions/edit-3").get();
    expect(snap.exists).toBe(false);
  });
});

describe("commitGroup", () => {
  it("writes a worklog entry per company per day, rounded to 5 minutes, and marks sessions logged", async () => {
    const sess = [session({ id: "commit-1", companyId: "cX", company: "Client X", start: 0, end: 57 * 60000, date: "2026-02-01" })];
    const gs = groups(sess, "2026-02-01");
    await commitGroup(gs[0]!, "2026-02-01", "wrote the report", 50);
    const entry = await db.doc("worklog/2026-02-01-cX").get();
    // 57 min rounds to 55, stored as hours to 2 decimal places.
    expect(entry.data().hours).toBe(0.92);
    expect(entry.data().hourlyRate).toBe(50);
    const s = await db.doc("sessions/commit-1").get();
    expect(s.data().logged).toBe(true);
  });
});
