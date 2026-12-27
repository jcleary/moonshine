import { describe, expect, it } from "vitest";
import { groupLabel, noteWhen } from "../src/features/notes/shared.js";

describe("notes helpers", () => {
  it("groupLabel buckets by age", () => {
    const now = Date.now();
    expect(groupLabel(now)).toBe("Today");
    expect(groupLabel(now - 3 * 86400000)).toBe("Previous 7 days");
    expect(groupLabel(now - 30 * 86400000)).toBe("Earlier");
  });

  it("noteWhen shows a clock time for today, else a short date", () => {
    expect(noteWhen(Date.now())).toMatch(/^\d{2}:\d{2}$/);
    expect(noteWhen(Date.now() - 2 * 86400000)).not.toMatch(/^\d{2}:\d{2}$/);
  });
});
