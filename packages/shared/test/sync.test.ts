import { describe, expect, it } from "vitest";
import { shouldApplyOp, shouldApplyPulledDoc, toTombstone, type StoredDoc } from "../src/sync.js";

const base: StoredDoc = { collection: "todos", id: "1", data: { text: "a" }, updatedAt: 100, deleted: false, seq: 1 };

describe("shouldApplyOp (server LWW)", () => {
  it("accepts a write when nothing is stored yet", () => {
    expect(shouldApplyOp({ collection: "todos", id: "1", data: {}, updatedAt: 1 }, null)).toBe(true);
  });

  it("rejects a write older than the stored doc", () => {
    expect(shouldApplyOp({ collection: "todos", id: "1", data: {}, updatedAt: 50 }, base)).toBe(false);
  });

  it("accepts a write newer than the stored doc", () => {
    expect(shouldApplyOp({ collection: "todos", id: "1", data: {}, updatedAt: 150 }, base)).toBe(true);
  });

  it("accepts a write with the same updatedAt (idempotent retry)", () => {
    expect(shouldApplyOp({ collection: "todos", id: "1", data: {}, updatedAt: 100 }, base)).toBe(true);
  });
});

describe("toTombstone", () => {
  it("drops the data but keeps the key and updatedAt", () => {
    const t = toTombstone({ collection: "todos", id: "1", data: { text: "a" }, updatedAt: 200 });
    expect(t).toEqual({ collection: "todos", id: "1", data: null, updatedAt: 200, deleted: true });
  });

  it("a delete loses to a newer live write under the same LWW rule", () => {
    const del = toTombstone({ collection: "todos", id: "1", data: {}, updatedAt: 50 });
    expect(shouldApplyOp(del, base)).toBe(false);
  });

  it("a delete newer than the stored doc wins", () => {
    const del = toTombstone({ collection: "todos", id: "1", data: {}, updatedAt: 150 });
    expect(shouldApplyOp(del, base)).toBe(true);
  });
});

describe("shouldApplyPulledDoc (client merge-on-pull)", () => {
  it("applies the server doc when there is no pending outbox op", () => {
    expect(shouldApplyPulledDoc({ updatedAt: 100 }, null)).toBe(true);
  });

  it("keeps the local copy when the pending outbox op is newer", () => {
    expect(shouldApplyPulledDoc({ updatedAt: 100 }, { updatedAt: 150 })).toBe(false);
  });

  it("applies the server doc when the pending op is older or equal", () => {
    expect(shouldApplyPulledDoc({ updatedAt: 100 }, { updatedAt: 100 })).toBe(true);
    expect(shouldApplyPulledDoc({ updatedAt: 100 }, { updatedAt: 50 })).toBe(true);
  });
});
