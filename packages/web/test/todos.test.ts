import { describe, expect, it } from "vitest";
import { colOf, hl, matchFilter, moveCard, ordOf, tagChips, type Todo } from "../src/features/todos/shared.js";
import { db } from "../src/store/localdb.js";

function todo(over: Partial<Todo>): Todo {
  return { id: "1", text: "x", done: false, createdAt: 1000, ...over };
}

describe("colOf", () => {
  it("is done when the to-do is done, regardless of col", () => {
    expect(colOf(todo({ done: true, col: "waiting" }))).toBe("done");
  });
  it("falls back to backlog with no col", () => {
    expect(colOf(todo({}))).toBe("backlog");
  });
  it("keeps col if unticked", () => {
    expect(colOf(todo({ col: "inprogress" }))).toBe("inprogress");
  });
  it("treats a stray 'done' col value as backlog (col must never store done)", () => {
    expect(colOf(todo({ col: "done" }))).toBe("backlog");
  });
});

describe("ordOf", () => {
  it("prefers order, then createdAt, then 0", () => {
    expect(ordOf(todo({ order: 5, createdAt: 1 }))).toBe(5);
    expect(ordOf(todo({ createdAt: 7 }))).toBe(7);
  });
});

describe("matchFilter", () => {
  const x = todo({ text: "write the report", tags: ["clienta"] });
  it("matches everything with no filter or search", () => {
    expect(matchFilter(x, "", "")).toBe(true);
  });
  it("filters by tag", () => {
    expect(matchFilter(x, "clientb", "")).toBe(false);
    expect(matchFilter(x, "clienta", "")).toBe(true);
  });
  it("__none matches only untagged cards", () => {
    expect(matchFilter(x, "__none", "")).toBe(false);
    expect(matchFilter(todo({ text: "y" }), "__none", "")).toBe(true);
  });
  it("searches text, tags and meeting, case-insensitively, all words required", () => {
    expect(matchFilter(x, "", "REPORT")).toBe(true);
    expect(matchFilter(x, "", "report nope")).toBe(false);
  });
});

describe("hl", () => {
  it("escapes with no search", () => {
    expect(hl("<b>a & b</b>", "")).toBe("&lt;b&gt;a &amp; b&lt;/b&gt;");
  });
  it("wraps matches in <mark> without splitting entities", () => {
    expect(hl("a & report", "report")).toBe("a &amp; <mark>report</mark>");
  });
});

describe("tagChips", () => {
  it("renders a chip per tag, with a remove button when editable", () => {
    const html = tagChips(["clienta"], todo({ tags: ["clienta"] }), true);
    expect(html).toContain("clienta");
    expect(html).toContain('data-act="untag"');
  });
  it("omits the remove button when read-only", () => {
    const html = tagChips(["clienta"], todo({ tags: ["clienta"] }), false);
    expect(html).not.toContain("data-act=\"untag\"");
    expect(html).toContain('class="tag ro"');
  });
});

describe("moveCard", () => {
  it("marks done and stamps doneAt when moved to done", async () => {
    await db.doc("todos/move-a").set({ text: "x", done: false, createdAt: 1 });
    await moveCard([todo({ id: "move-a" })], "move-a", "done", null);
    const snap = await db.doc("todos/move-a").get();
    expect(snap.data().done).toBe(true);
    expect(typeof snap.data().doneAt).toBe("number");
  });

  it("orders a card between its new peers", async () => {
    await db.doc("todos/move-b1").set({ text: "b1", done: false, createdAt: 1, col: "waiting", order: 0 });
    await db.doc("todos/move-b2").set({ text: "b2", done: false, createdAt: 1, col: "waiting", order: 100 });
    await db.doc("todos/move-b3").set({ text: "b3", done: false, createdAt: 1 });
    const peers = [todo({ id: "move-b1", col: "waiting", order: 0 }), todo({ id: "move-b2", col: "waiting", order: 100 }), todo({ id: "move-b3" })];
    await moveCard(peers, "move-b3", "waiting", "move-b2");
    const snap = await db.doc("todos/move-b3").get();
    expect(snap.data().order).toBe(50);
    expect(snap.data().col).toBe("waiting");
  });
});
