// Today's meetings (INTEGRATIONS.md "Today's meetings"): merges every
// configured account's calendar into one filtered, deduplicated, sorted
// list, for Notes to auto-name a note after the meeting going on now
// (SPEC.md). Filtering follows private/legacy/index.html's gEvent: skip
// cancelled, all-day, transparent/free, out-of-office/working-location/
// focus-time events, and ones the owner declined.
import type { Account, Config } from "@moonshine/shared";
import { type ComposioClient, type Env as ComposioEnv } from "./composio.js";
import { loadConfig, type Env as ConfigEnv } from "./config.js";

export interface Env extends ComposioEnv, ConfigEnv {}

export interface Meeting {
  title: string;
  start: number;
  end: number;
  cal: string;
}

function tzOffsetMinutes(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })
    .formatToParts(at)
    .reduce(
      (acc, p) => {
        acc[p.type] = p.value;
        return acc;
      },
      {} as Record<string, string>,
    );
  const asUtc = Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!, +parts.second!);
  return (asUtc - at.getTime()) / 60000;
}

/** Today's [start, end) in the owner's time zone, as UTC instants. */
function todayRange(now: Date, timeZone: string): { startMs: number; endMs: number } {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  const startMs = Date.UTC(y, m - 1, d, 0, 0, 0) - tzOffsetMinutes(now, timeZone) * 60000;
  return { startMs, endMs: startMs + 24 * 3600 * 1000 };
}

interface GoogleEvent {
  status?: string;
  summary?: string;
  start?: { dateTime?: string };
  end?: { dateTime?: string };
  transparency?: string;
  eventType?: string;
  attendees?: { self?: boolean; responseStatus?: string }[];
}

function fromGoogleEvent(e: GoogleEvent, cal: string): Meeting | null {
  if (!e.start?.dateTime || e.status === "cancelled" || e.transparency === "transparent") return null;
  if (e.eventType && /outOfOffice|workingLocation|focusTime/i.test(e.eventType)) return null;
  if (e.attendees?.find((a) => a.self)?.responseStatus === "declined") return null;
  const start = Date.parse(e.start.dateTime);
  const end = e.end?.dateTime ? Date.parse(e.end.dateTime) : NaN;
  if (isNaN(start) || isNaN(end)) return null;
  return { title: (e.summary ?? "").trim() || "(No title)", start, end, cal };
}

interface OutlookEvent {
  subject?: string;
  isAllDay?: boolean;
  isCancelled?: boolean;
  start?: { dateTime?: string };
  end?: { dateTime?: string };
  responseStatus?: { response?: string };
}

function fromOutlookEvent(e: OutlookEvent, cal: string): Meeting | null {
  if (!e.start?.dateTime || e.isAllDay || e.isCancelled || e.responseStatus?.response === "declined") return null;
  const start = Date.parse(`${e.start.dateTime}Z`);
  const end = e.end?.dateTime ? Date.parse(`${e.end.dateTime}Z`) : NaN;
  if (isNaN(start) || isNaN(end)) return null;
  return { title: (e.subject ?? "").trim() || "(No title)", start, end, cal };
}

async function meetingsFor(account: Account, startMs: number, endMs: number, env: Env, execute: ComposioClient): Promise<Meeting[]> {
  if (account.provider === "gmail") {
    const result = await execute(
      "GOOGLECALENDAR_EVENTS_LIST",
      account.composio.calendar,
      { calendarId: account.calendarId ?? "primary", timeMin: new Date(startMs).toISOString(), timeMax: new Date(endMs).toISOString(), singleEvents: true, orderBy: "startTime", maxResults: 100 },
      env,
    );
    if (!result.successful) return [];
    const items = (result.data as { items?: GoogleEvent[] } | undefined)?.items ?? [];
    return items.map((e) => fromGoogleEvent(e, account.key)).filter((x): x is Meeting => !!x);
  }
  // Requesting UTC keeps the filter bounds and the returned dateTimes in the same zone, so no wall-clock conversion is needed.
  const result = await execute(
    "OUTLOOK_LIST_EVENTS",
    account.composio.calendar,
    {
      timezone: "UTC",
      top: 100,
      orderby: ["start/dateTime"],
      select: ["subject", "start", "end", "isAllDay", "isCancelled", "responseStatus"],
      filter: `start/dateTime ge '${new Date(startMs).toISOString()}' and start/dateTime le '${new Date(endMs).toISOString()}'`,
    },
    env,
  );
  if (!result.successful) return [];
  const items = (result.data as { value?: OutlookEvent[] } | undefined)?.value ?? [];
  return items.map((e) => fromOutlookEvent(e, account.key)).filter((x): x is Meeting => !!x);
}

function dedupeAndSort(lists: Meeting[][]): Meeting[] {
  const seen = new Set<string>();
  return lists
    .flat()
    .filter((m) => {
      const key = `${m.title}|${m.start}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.start - b.start);
}

/** `GET /calendar/today`: today's meetings across every configured calendar, merged and deduplicated. */
export async function handleTodaysMeetings(_request: Request, env: Env, execute: ComposioClient): Promise<Response> {
  const config = await loadConfig(env);
  if (!config) return Response.json({ meetings: [] });
  const { startMs, endMs } = todayRange(new Date(), config.owner.timezone);
  const lists = await Promise.all(config.accounts.map((a) => meetingsFor(a, startMs, endMs, env, execute).catch(() => [])));
  return Response.json({ meetings: dedupeAndSort(lists) });
}
