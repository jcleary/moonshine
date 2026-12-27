// Archive & RSVP actions (INTEGRATIONS.md "Archive email", "Reply to
// invite"), calling the Worker's Composio-backed endpoints — the Worker
// looks up each account's provider from config, so this module never
// branches on gmail vs outlook itself (private/legacy/index.html's
// archiveItem/respondInvite did; that's server-side now).
//
// `pending` is set on the item before the call and cleared after, so a
// failed or offline attempt leaves a durable marker that retryPending()
// retries later (PLAN.md phase 4: "queue archive/respond ... run on
// reconnect" — reusing the existing doc-sync write path as the queue).
import { api } from "../../store/sync.js";
import { toast } from "../../shared/toast.js";
import { type Day, type DayItem, patchItem } from "./shared.js";

async function callWorker(path: string, body: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.ok) return { ok: true };
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: data.error ?? `request failed (${res.status})` };
  } catch {
    return { ok: false, error: "offline" };
  }
}

function archiveIds(item: DayItem): string[] | undefined {
  return item.threadIds ?? item.messageIds;
}

export async function archiveItem(dayId: string, item: DayItem, undo: boolean): Promise<void> {
  const ids = archiveIds(item);
  if (!ids?.length) return;
  await patchItem(dayId, item.id, { pending: undo ? "undoArchive" : "archive" });
  const result = await callWorker("/mail/archive", { accountKey: item.source, ids, undo });
  if (!result.ok) {
    toast(undo ? "Couldn't undo the archive — will retry when back online." : "Couldn't archive — will retry when back online.");
    return;
  }
  await patchItem(dayId, item.id, { status: undo ? "" : "archived", closedAt: undo ? undefined : Date.now(), pending: undefined });
}

export async function respondInvite(dayId: string, item: DayItem, response: "accepted" | "tentative" | "declined"): Promise<void> {
  if (!item.invite) return;
  await patchItem(dayId, item.id, { pending: response });
  const result = await callWorker("/calendar/respond", {
    accountKey: item.invite.cal,
    calendarId: item.invite.calendarId,
    eventId: item.invite.eventId,
    response,
  });
  if (!result.ok) {
    toast("Couldn't send the response — will retry when back online.");
    return;
  }
  const ids = archiveIds(item);
  const archived = !!ids?.length && (await callWorker("/mail/archive", { accountKey: item.source, ids, undo: false })).ok;
  await patchItem(dayId, item.id, { invite: { ...item.invite, response }, status: archived ? "archived" : "done", closedAt: Date.now(), pending: undefined });
  toast(archived ? "Response sent and the invite email archived." : "Response sent; left in the inbox.");
}

/** Retries every item still marked pending from an earlier call that failed or had no network. */
export async function retryPending(days: Day[]): Promise<void> {
  for (const day of days) {
    for (const item of day.items) {
      if (item.pending === "archive") await archiveItem(day.id, item, false);
      else if (item.pending === "undoArchive") await archiveItem(day.id, item, true);
      else if (item.pending) await respondInvite(day.id, item, item.pending);
    }
  }
}
