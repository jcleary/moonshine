// Email briefing data shape (DATA_MODEL.md days/{YYYY-MM-DD}) and pure
// helpers (private/legacy/index.html's renderBrief, lines ~808-862). The
// briefing job that writes this collection is phase 5 (BRIEFING_TASK.md);
// this just displays whatever's there. Archive and RSVP (phase 4,
// briefing/actions.ts) call the Worker's Composio-backed endpoints; only
// Done, Undo and "Move to to-do" are plain local writes.
import { db } from "../../store/localdb.js";

export interface DayItem {
  id: string;
  title: string;
  detail: string;
  more?: string;
  tag: string;
  source: string;
  threadIds?: string[];
  messageIds?: string[];
  url?: string;
  status: "" | "done" | "archived" | "moved";
  closedAt?: number;
  invite?: { cal: string; calendarId?: string; eventId: string; when: string; clash?: string; response?: "accepted" | "tentative" | "declined" };
  /** An archive/RSVP call that hasn't confirmed yet — set before the call, cleared after, so a failed or offline attempt is retried (briefing/actions.ts's retryPending). */
  pending?: "archive" | "undoArchive" | "accepted" | "tentative" | "declined";
}

export interface Day {
  id: string;
  date: string;
  covers?: string;
  generatedAt: string;
  items: DayItem[];
}

export const LABEL: Record<string, string> = { done: "✓ Done", archived: "✓ Archived", moved: "→ Moved to to-do" };
export const RSVP_LABEL: Record<string, string> = { accepted: "✓ Accepted", tentative: "? Maybe", declined: "✗ Declined" };

export function watchDays(onNext: (days: Day[]) => void): () => void {
  return db
    .collection("days")
    .orderBy("date", "desc")
    .limit(30)
    .onSnapshot((snap) => onNext(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Day, "id">) }))));
}

export function openCount(day: Day): number {
  return day.items.filter((i) => !i.status).length;
}

export async function setItemStatus(dayId: string, itemId: string, status: DayItem["status"]): Promise<void> {
  await patchItem(dayId, itemId, { status, closedAt: status ? Date.now() : undefined });
}

export async function patchItem(dayId: string, itemId: string, patch: Partial<DayItem>): Promise<void> {
  const ref = db.doc(`days/${dayId}`);
  const snap = await ref.get();
  if (!snap.exists) return;
  const day = snap.data() as unknown as Day;
  const items = day.items.map((i) => (i.id === itemId ? { ...i, ...patch } : i));
  await ref.update({ items });
}
