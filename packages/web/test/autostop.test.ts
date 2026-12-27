import { describe, expect, it } from "vitest";
import { decideStop, shouldShowResume } from "../src/features/timer/autostop.js";

describe("decideStop", () => {
  it("reports sleep when the wall clock jumped more than 60s past the monotonic clock", () => {
    expect(decideStop(100_000, 61_000, 39_000, null)).toEqual({ reason: "sleep", end: 39_000 });
  });

  it("ignores a probe when the gap is under the sleep threshold but the Mac is locked", () => {
    expect(decideStop(100_000, 0, 0, { idleSeconds: 20, locked: true })).toEqual({ reason: "lock", end: 100_000 - 20_000 });
  });

  it("reports idle once idle time reaches 10 minutes, even unlocked", () => {
    expect(decideStop(100_000, 0, 0, { idleSeconds: 600, locked: false })).toEqual({ reason: "idle", end: 100_000 - 600_000 });
  });

  it("does nothing when unlocked and under the idle threshold", () => {
    expect(decideStop(100_000, 0, 0, { idleSeconds: 599, locked: false })).toBeNull();
  });

  it("does nothing with no probe and no sleep gap", () => {
    expect(decideStop(100_000, 0, 0, null)).toBeNull();
  });
});

describe("shouldShowResume", () => {
  it("is true once back, unlocked and settled", () => {
    expect(shouldShowResume(true, true, { idleSeconds: 5, locked: false })).toBe(true);
  });

  it("is false while still locked", () => {
    expect(shouldShowResume(true, true, { idleSeconds: 5, locked: true })).toBe(false);
  });

  it("is false while the overlay is already showing", () => {
    expect(shouldShowResume(true, false, { idleSeconds: 5, locked: false })).toBe(false);
  });

  it("is false when not waiting for a return", () => {
    expect(shouldShowResume(false, true, { idleSeconds: 5, locked: false })).toBe(false);
  });
});
