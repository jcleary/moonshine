import { describe, expect, it } from "vitest";
import { addMin, amount, hhmm, periods } from "../src/features/hours/shared.js";

describe("hours helpers", () => {
  it("hhmm formats hours as H:MM", () => {
    expect(hhmm(1.5)).toBe("1:30");
    expect(hhmm(0)).toBe("0:00");
    expect(hhmm(-0.25)).toBe("-0:15");
  });

  it("addMin wraps across midnight", () => {
    expect(addMin("23:50", 20)).toBe("00:10");
    expect(addMin("00:10", -20)).toBe("23:50");
  });

  it("amount multiplies hours by the entry's own rate, or 0 with no rate", () => {
    expect(amount({ id: "1", companyId: "c", company: "Co", date: "2026-01-01", hours: 2, hourlyRate: 50 })).toBe(100);
    expect(amount({ id: "1", companyId: "c", company: "Co", date: "2026-01-01", hours: 2, hourlyRate: null })).toBe(0);
  });

  it("periods always includes the current month, plus every month with an entry", () => {
    const now = new Date();
    const per = periods([{ id: "1", companyId: "c", company: "Co", date: "2024-03-15", hours: 1, hourlyRate: null }]);
    expect(per[0]).toEqual([now.getFullYear(), now.getMonth()]);
    expect(per).toContainEqual([2024, 2]);
  });
});
