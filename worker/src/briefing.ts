// Mail and calendar reads for the morning briefing job (BRIEFING_TASK.md), so
// the scheduled task only ever talks to Moonshine's MCP endpoint and never
// needs its own Composio connector: these wrap the same Composio client
// mail.ts/calendar.ts/meetings.ts already use for archive/RSVP/today's
// meetings. The briefing prompt keeps doing the judgement calls (urgency,
// which invites need a reply, what clashes) — these just fetch and
// normalise, same split as meetings.ts already does for "today's meetings".
import type { Account, Config } from "@moonshine/shared";
import { type ComposioClient, type Env as ComposioEnv } from "./composio.js";

export interface Env extends ComposioEnv {}

export interface InboxMail {
  accountKey: string;
  provider: "gmail" | "outlook";
  id: string; // Gmail thread id / Outlook message id — what mail/archive takes
  messageId?: string; // Gmail message id, when it differs from the thread id
  subject: string;
  from: string;
  snippet: string;
  receivedAt: string; // ISO
  link: string;
}

interface GmailMessage {
  sender?: string;
  subject?: string;
  messageId?: string;
  threadId?: string;
  display_url?: string;
  messageText?: string;
  messageTimestamp?: string;
}

interface OutlookMessage {
  id?: string;
  subject?: string;
  from?: { emailAddress?: { name?: string; address?: string } };
  receivedDateTime?: string;
  bodyPreview?: string;
  webLink?: string;
}

async function inboxFor(account: Account, sinceMs: number, gmailQuery: string | undefined, env: Env, execute: ComposioClient): Promise<InboxMail[]> {
  if (account.provider === "gmail") {
    // after:/before: are whole-UTC-day grain (Composio's own schema note), so
    // ask a day early and filter precisely against messageTimestamp after.
    const afterDate = new Date(sinceMs - 24 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, "/");
    const query = gmailQuery ?? `in:inbox after:${afterDate}`;
    const result = await execute("GMAIL_FETCH_EMAILS", account.composio.mail, { query, verbose: false, max_results: 50 }, env);
    if (!result.successful) return [];
    const messages = (result.data as { messages?: GmailMessage[] } | undefined)?.messages ?? [];
    return messages
      .filter((m) => m.messageTimestamp && (gmailQuery || Date.parse(m.messageTimestamp) >= sinceMs))
      .map((m) => ({
        accountKey: account.key,
        provider: "gmail" as const,
        id: m.threadId ?? m.messageId ?? "",
        messageId: m.messageId,
        subject: m.subject ?? "(no subject)",
        from: m.sender ?? "",
        snippet: m.messageText ?? "",
        receivedAt: m.messageTimestamp!,
        link: m.display_url ?? "",
      }));
  }

  if (gmailQuery) return []; // a raw Gmail query (e.g. chat notifications) has no Outlook equivalent

  const result = await execute(
    "OUTLOOK_LIST_MESSAGES",
    account.composio.mail,
    { folder: "inbox", received_date_time_ge: new Date(sinceMs).toISOString(), top: 50, select: ["id", "subject", "from", "receivedDateTime", "bodyPreview", "webLink"] },
    env,
  );
  if (!result.successful) return [];
  const items = (result.data as { value?: OutlookMessage[] } | undefined)?.value ?? [];
  return items
    .filter((m) => m.id && m.receivedDateTime)
    .map((m) => ({
      accountKey: account.key,
      provider: "outlook" as const,
      id: m.id!,
      subject: m.subject ?? "(no subject)",
      from: m.from?.emailAddress ? `${m.from.emailAddress.name ?? ""} <${m.from.emailAddress.address ?? ""}>`.trim() : "",
      snippet: m.bodyPreview ?? "",
      receivedAt: m.receivedDateTime!,
      link: m.webLink ?? "",
    }));
}

/**
 * Mail still in the inbox, received since `sinceMs`, across every configured account.
 * `gmailQuery`, if given, replaces the default `in:inbox after:...` search for gmail
 * accounts only (e.g. chat-notification emails: `from:chat-noreply@google.com -in:inbox`)
 * — outlook accounts have no equivalent and are skipped for that call.
 */
export async function listInbox(config: Config, sinceMs: number, env: Env, execute: ComposioClient, gmailQuery?: string): Promise<InboxMail[]> {
  const lists = await Promise.all(config.accounts.map((a) => inboxFor(a, sinceMs, gmailQuery, env, execute).catch(() => [])));
  return lists.flat().sort((a, b) => Date.parse(a.receivedAt) - Date.parse(b.receivedAt));
}

export type ResponseStatus = "needsAction" | "accepted" | "declined" | "tentative" | "organizer" | "none";

export interface CalEvent {
  accountKey: string;
  calendarId?: string;
  eventId: string;
  title: string;
  start: string; // ISO
  end: string; // ISO
  responseStatus: ResponseStatus;
}

interface GoogleEvent {
  id?: string;
  status?: string;
  summary?: string;
  start?: { dateTime?: string };
  end?: { dateTime?: string };
  organizer?: { self?: boolean };
  attendees?: { self?: boolean; responseStatus?: string }[];
}

function fromGoogleEvent(e: GoogleEvent, account: Account): CalEvent | null {
  if (!e.id || !e.start?.dateTime || !e.end?.dateTime || e.status === "cancelled") return null;
  const self = e.attendees?.find((a) => a.self);
  const responseStatus: ResponseStatus = e.organizer?.self ? "organizer" : self?.responseStatus === "needsAction" ? "needsAction" : (self?.responseStatus as ResponseStatus) ?? "none";
  return { accountKey: account.key, calendarId: account.calendarId ?? "primary", eventId: e.id, title: (e.summary ?? "").trim() || "(No title)", start: e.start.dateTime, end: e.end.dateTime, responseStatus };
}

interface OutlookEvent {
  id?: string;
  subject?: string;
  isCancelled?: boolean;
  start?: { dateTime?: string };
  end?: { dateTime?: string };
  isOrganizer?: boolean;
  responseStatus?: { response?: string };
}

const OUTLOOK_RESPONSE: Record<string, ResponseStatus> = { none: "needsAction", notResponded: "needsAction", accepted: "accepted", declined: "declined", tentativelyAccepted: "tentative", organizer: "organizer" };

function fromOutlookEvent(e: OutlookEvent, account: Account): CalEvent | null {
  if (!e.id || !e.start?.dateTime || !e.end?.dateTime || e.isCancelled) return null;
  const responseStatus: ResponseStatus = e.isOrganizer ? "organizer" : (OUTLOOK_RESPONSE[e.responseStatus?.response ?? "none"] ?? "none");
  return { accountKey: account.key, eventId: e.id, title: (e.subject ?? "").trim() || "(No title)", start: `${e.start.dateTime}Z`, end: `${e.end.dateTime}Z`, responseStatus };
}

async function eventsFor(account: Account, startMs: number, endMs: number, env: Env, execute: ComposioClient): Promise<CalEvent[]> {
  if (account.provider === "gmail") {
    const result = await execute(
      "GOOGLECALENDAR_EVENTS_LIST",
      account.composio.calendar,
      { calendarId: account.calendarId ?? "primary", timeMin: new Date(startMs).toISOString(), timeMax: new Date(endMs).toISOString(), singleEvents: true, orderBy: "startTime", maxResults: 100 },
      env,
    );
    if (!result.successful) return [];
    const items = (result.data as { items?: GoogleEvent[] } | undefined)?.items ?? [];
    return items.map((e) => fromGoogleEvent(e, account)).filter((x): x is CalEvent => !!x);
  }
  const result = await execute(
    "OUTLOOK_LIST_EVENTS",
    account.composio.calendar,
    {
      timezone: "UTC",
      top: 100,
      orderby: ["start/dateTime"],
      select: ["id", "subject", "start", "end", "isCancelled", "isOrganizer", "responseStatus"],
      filter: `start/dateTime ge '${new Date(startMs).toISOString()}' and start/dateTime le '${new Date(endMs).toISOString()}'`,
    },
    env,
  );
  if (!result.successful) return [];
  const items = (result.data as { value?: OutlookEvent[] } | undefined)?.value ?? [];
  return items.map((e) => fromOutlookEvent(e, account)).filter((x): x is CalEvent => !!x);
}

/** Every calendar event (not just invites) in the next `days`, across every configured calendar, so the caller can tell which need a reply and work out clashes itself. */
export async function listInvites(config: Config, days: number, env: Env, execute: ComposioClient): Promise<CalEvent[]> {
  const startMs = Date.now();
  const endMs = startMs + days * 24 * 3600 * 1000;
  const lists = await Promise.all(config.accounts.map((a) => eventsFor(a, startMs, endMs, env, execute).catch(() => [])));
  return lists.flat().sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}
