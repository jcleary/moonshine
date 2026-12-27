// Today's meetings, fetched from the Worker and cached client-side for 5
// minutes (private/legacy/index.html's N.cal/N.calAt/N.calBusy): the
// "+ New note" auto-name and the Meeting picker both want the same list,
// and it's cheap but not free.
import { api } from "../../store/sync.js";
import type { Meeting } from "./shared.js";

const CACHE_MS = 5 * 60_000;
let cache: Meeting[] | null = null;
let cacheAt = 0;
let inFlight: Promise<Meeting[]> | null = null;

export async function todaysMeetings(force = false): Promise<Meeting[]> {
  if (!force && cache && Date.now() - cacheAt < CACHE_MS) return cache;
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const res = await api("/calendar/today");
      if (!res.ok) return cache ?? [];
      const { meetings } = (await res.json()) as { meetings: Meeting[] };
      cache = meetings;
      cacheAt = Date.now();
      return meetings;
    } catch {
      return cache ?? [];
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/** The meeting going on now, or starting within `lookaheadMinutes`; the one that started most recently wins. */
export function currentMeeting(list: Meeting[], lookaheadMinutes: number, at = Date.now()): Meeting | null {
  const candidates = list.filter((m) => m.start - lookaheadMinutes * 60_000 <= at && at < m.end);
  candidates.sort((a, b) => Number(b.start <= at) - Number(a.start <= at) || b.start - a.start);
  return candidates[0] ?? null;
}
