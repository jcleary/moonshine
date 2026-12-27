// Notes data shape (DATA_MODEL.md notes/{id}) and pure helpers (private/
// legacy/index.html's N object, lines ~1813-1879). The old localStorage
// backup for unsynced saves (NOTE_BAK, restoreNoteBackups) isn't ported:
// the local store's outbox already makes every write durable offline.
import { db } from "../../store/localdb.js";

export interface Meeting {
  title: string;
  start: number;
  end: number;
  cal: string;
}

export interface Note {
  id: string;
  title: string;
  body: string;
  createdAt: number;
  updatedAt: number;
  meeting: Meeting | null;
  people: string[];
}

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const clockOf = (ms: number): string => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

export function noteWhen(ms: number): string {
  const d = new Date(ms);
  const t = new Date();
  if (d.toDateString() === t.toDateString()) return clockOf(ms);
  const y = new Date(t.getFullYear(), t.getMonth(), t.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}${d.getFullYear() !== t.getFullYear() ? ` ${d.getFullYear()}` : ""}`;
}

export function groupLabel(updatedAt: number): "Today" | "Previous 7 days" | "Earlier" {
  const t0 = new Date();
  t0.setHours(0, 0, 0, 0);
  const w0 = t0.getTime() - 6 * 86400000;
  if (updatedAt >= t0.getTime()) return "Today";
  if (updatedAt >= w0) return "Previous 7 days";
  return "Earlier";
}

export function watchNotes(onNext: (notes: Note[]) => void): () => void {
  return db.collection("notes").onSnapshot((snap) => onNext(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Note, "id">) }))));
}

export async function newNote(people: string[] = []): Promise<string> {
  const now = Date.now();
  const ref = db.collection("notes").doc();
  await ref.set({ title: "", body: "", createdAt: now, updatedAt: now, meeting: null, people });
  return ref.id;
}

export async function saveNote(id: string, patch: Partial<Pick<Note, "title" | "body">>): Promise<void> {
  await db.doc(`notes/${id}`).update({ ...patch, updatedAt: Date.now() });
}

export async function setNotePeople(id: string, people: string[]): Promise<void> {
  await db.doc(`notes/${id}`).update({ people, updatedAt: Date.now() });
}

export async function getNote(id: string): Promise<Note | null> {
  const snap = await db.doc(`notes/${id}`).get();
  return snap.exists ? ({ id, ...(snap.data() as Omit<Note, "id">) } as Note) : null;
}

/** Sets or clears a note's meeting (the Meeting picker, SPEC.md's Notes section), optionally renaming it too. */
export async function setNoteMeeting(id: string, meeting: Meeting | null, title?: string): Promise<void> {
  const patch: Record<string, unknown> = { meeting, updatedAt: Date.now() };
  if (title !== undefined) patch.title = title;
  await db.doc(`notes/${id}`).update(patch);
}

export async function deleteNote(id: string): Promise<void> {
  await db.doc(`notes/${id}`).delete();
}
