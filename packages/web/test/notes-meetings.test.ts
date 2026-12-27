import { describe, expect, it } from "vitest";
import { currentMeeting } from "../src/features/notes/meetings.js";
import type { Meeting } from "../src/features/notes/shared.js";

function meeting(over: Partial<Meeting>): Meeting {
  return { title: "x", start: 0, end: 0, cal: "work", ...over };
}

describe("currentMeeting", () => {
  const now = 1_000_000;

  it("picks a meeting already underway", () => {
    const m = meeting({ title: "Standup", start: now - 60_000, end: now + 60_000 });
    expect(currentMeeting([m], 10, now)).toEqual(m);
  });

  it("picks a meeting starting within the lookahead window", () => {
    const m = meeting({ title: "Soon", start: now + 5 * 60_000, end: now + 30 * 60_000 });
    expect(currentMeeting([m], 10, now)).toEqual(m);
  });

  it("ignores a meeting starting beyond the lookahead window", () => {
    const m = meeting({ title: "Later", start: now + 15 * 60_000, end: now + 30 * 60_000 });
    expect(currentMeeting([m], 10, now)).toBeNull();
  });

  it("ignores a meeting that's already ended", () => {
    const m = meeting({ title: "Past", start: now - 60 * 60_000, end: now - 60_000 });
    expect(currentMeeting([m], 10, now)).toBeNull();
  });

  it("prefers the one that started most recently when several are underway", () => {
    const earlier = meeting({ title: "Earlier", start: now - 30 * 60_000, end: now + 30 * 60_000 });
    const later = meeting({ title: "Later", start: now - 5 * 60_000, end: now + 30 * 60_000 });
    expect(currentMeeting([earlier, later], 10, now)).toEqual(later);
  });

  it("prefers an already-started meeting over one only starting soon", () => {
    const started = meeting({ title: "Started", start: now - 5 * 60_000, end: now + 30 * 60_000 });
    const upcoming = meeting({ title: "Upcoming", start: now + 5 * 60_000, end: now + 30 * 60_000 });
    expect(currentMeeting([upcoming, started], 10, now)).toEqual(started);
  });
});
