// Reply to a calendar invite (INTEGRATIONS.md "Reply to invite").
import type { Account, Config } from "@moonshine/shared";
import { type ComposioClient, type Env as ComposioEnv } from "./composio.js";
import { loadConfig, type Env as ConfigEnv } from "./config.js";

export interface Env extends ComposioEnv, ConfigEnv {}

export type RsvpResponse = "accepted" | "tentative" | "declined";

async function respondGoogle(calendarId: string, eventId: string, response: RsvpResponse, connectedAccountId: string, env: Env, execute: ComposioClient): Promise<void> {
  const result = await execute("GOOGLECALENDAR_PATCH_EVENT", connectedAccountId, { calendar_id: calendarId, event_id: eventId, rsvp_response: response }, env);
  if (!result.successful) throw new Error(result.error ?? "Google Calendar didn't confirm the response");
}

async function respondOutlook(eventId: string, response: RsvpResponse, connectedAccountId: string, env: Env, execute: ComposioClient): Promise<void> {
  const result =
    response === "declined"
      ? await execute("OUTLOOK_DECLINE_EVENT", connectedAccountId, { event_id: eventId }, env)
      : await execute("OUTLOOK_ACCEPT_EVENT", connectedAccountId, { event_id: eventId, response_type: response === "tentative" ? "tentative" : "accept" }, env);
  if (!result.successful) throw new Error(result.error ?? "Outlook didn't confirm the response");
}

function findAccount(config: Config, key: string): Account | undefined {
  return config.accounts.find((a) => a.key === key);
}

/** `POST /calendar/respond` `{ accountKey, calendarId?, eventId, response }`. */
export async function handleRespondInvite(request: Request, env: Env, execute: ComposioClient): Promise<Response> {
  const body = (await request.json().catch(() => null)) as
    | { accountKey?: string; calendarId?: string; eventId?: string; response?: RsvpResponse }
    | null;
  if (!body?.accountKey || !body.eventId || !["accepted", "tentative", "declined"].includes(body.response ?? "")) {
    return Response.json({ error: "accountKey, eventId and a valid response are required" }, { status: 400 });
  }

  const config = await loadConfig(env);
  const account = config && findAccount(config, body.accountKey);
  if (!account) return Response.json({ error: "unknown account" }, { status: 400 });

  try {
    if (account.provider === "gmail") {
      await respondGoogle(body.calendarId ?? account.calendarId ?? "primary", body.eventId, body.response!, account.composio.calendar, env, execute);
    } else {
      await respondOutlook(body.eventId, body.response!, account.composio.calendar, env, execute);
    }
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "response failed" }, { status: 502 });
  }
}
