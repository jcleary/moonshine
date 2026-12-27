import { describe, expect, it } from "vitest";
import { db, readOutbox, removeOutboxOps } from "../src/store/localdb.js";

describe("db.doc", () => {
  it("set/get round-trips and reports exists", async () => {
    const ref = db.doc("todo-set-get/t1");
    expect((await ref.get()).exists).toBe(false);
    await ref.set({ text: "Reply to Client A", done: false });
    const snap = await ref.get();
    expect(snap.exists).toBe(true);
    expect(snap.data()).toEqual({ text: "Reply to Client A", done: false });
  });

  it("update merges onto the existing doc", async () => {
    const ref = db.doc("todo-update/t1");
    await ref.set({ text: "a", done: false });
    await ref.update({ done: true, doneAt: 123 });
    expect((await ref.get()).data()).toEqual({ text: "a", done: true, doneAt: 123 });
  });

  it("delete tombstones the doc: exists becomes false", async () => {
    const ref = db.doc("todo-delete/t1");
    await ref.set({ text: "a" });
    await ref.delete();
    expect((await ref.get()).exists).toBe(false);
  });

  it("every write queues an outbox op; it can be cleared", async () => {
    const before = (await readOutbox()).length;
    const ref = db.doc("todo-outbox/t1");
    await ref.set({ text: "a" });
    const ops = await readOutbox();
    expect(ops.length).toBe(before + 1);
    const mine = ops[ops.length - 1];
    expect(mine).toMatchObject({ collection: "todo-outbox", id: "t1", data: { text: "a" }, deleted: false });
    await removeOutboxOps([mine.opId]);
    expect((await readOutbox()).length).toBe(before);
  });

  it("onSnapshot fires on every later write to the same doc", async () => {
    const ref = db.doc("todo-snap/t1");
    const seen: boolean[] = [];
    const unsubscribe = ref.onSnapshot((snap) => seen.push(snap.exists));
    await ref.set({ text: "a" });
    await ref.delete();
    await Promise.resolve();
    unsubscribe();
    expect(seen).toEqual([false, true, false]);
  });
});

describe("db.collection", () => {
  it("doc() with no id generates one; collections exclude deleted docs", async () => {
    const col = db.collection("board-basic");
    const ref = col.doc();
    expect(ref.id).toBeTruthy();
    await ref.set({ text: "new card" });
    const other = db.doc(`board-basic/${crypto.randomUUID()}`);
    await other.set({ text: "second" });
    await other.delete();

    const snap = await new Promise<{ docs: Array<{ id: string }> }>((resolve) => {
      const unsubscribe = col.onSnapshot((s) => {
        if (s.docs.some((d) => d.id === ref.id)) {
          unsubscribe();
          resolve(s);
        }
      });
    });
    expect(snap.docs.map((d) => d.id)).toEqual([ref.id]);
  });

  it("where/orderBy/limit filter, sort and cap results", async () => {
    const col = db.collection("days-query");
    await col.doc("2026-01-01").set({ date: "2026-01-01" });
    await col.doc("2026-01-02").set({ date: "2026-01-02" });
    await col.doc("2026-01-03").set({ date: "2026-01-03" });

    const snap = await new Promise<{ docs: Array<{ id: string }> }>((resolve) => {
      col.orderBy("date", "desc").limit(2).onSnapshot(resolve);
    });
    expect(snap.docs.map((d) => d.id)).toEqual(["2026-01-03", "2026-01-02"]);

    const filtered = await new Promise<{ docs: Array<{ id: string }> }>((resolve) => {
      col.where("date", ">=", "2026-01-02").onSnapshot(resolve);
    });
    expect(filtered.docs.map((d) => d.id).sort()).toEqual(["2026-01-02", "2026-01-03"]);
  });
});
