// Time tracker data shape and pure helpers, shared by the Today timer card
// and the Edit times page (private/legacy/index.html lines ~1134-1355).
// The legacy app's own offline-write queue (sessWrite/PQ) isn't ported: this
// app's local store (store/localdb.ts) already queues every write in its
// outbox, so a plain db.doc().set()/update() is already offline-safe.
// Likewise sleep/lock/idle auto-stop is Tauri-only (phase 3, DESKTOP.md).
import { atTime, round5, today } from "../../shared/date.js";
import { db } from "../../store/localdb.js";
import type { CrmNode } from "../people/shared.js";

export interface Session {
  id: string;
  company: string;
  companyId: string;
  date: string;
  start: number;
  end: number | null;
  lastBeat?: number;
  note: string;
  logged: boolean;
  loggedAt?: number;
  loggedHours?: number;
  stopReason: string;
}

export interface Company {
  id: string;
  name: string;
  hourlyRate: number | null;
}

export function running(sessions: Session[]): Session | null {
  return sessions.filter((s) => !s.end).sort((a, b) => b.start - a.start)[0] ?? null;
}

export function watchSessions(onNext: (sessions: Session[]) => void): () => void {
  return db.collection("sessions").onSnapshot((snap) => onNext(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Session, "id">) }))));
}

// Companies are crm/{id} docs with type "company" (People → Companies manages
// them); only those with onTimer checked show up here, so the client list
// doesn't fill with every company ever met without being asked to track time.
export function companiesFromCrm(nodes: CrmNode[]): Company[] {
  return nodes
    .filter((n) => n.type === "company" && n.onTimer)
    .map((n) => ({ id: n.id, name: n.name, hourlyRate: n.hourlyRate ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function watchCompanies(onNext: (companies: Company[]) => void): () => void {
  return db.collection("crm").onSnapshot((snap) => onNext(companiesFromCrm(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CrmNode, "id">) })))));
}

export function coById(companies: Company[], id: string): Company | undefined {
  return companies.find((c) => c.id === id);
}

export async function startTimer(companies: Company[], sessions: Session[], companyId: string): Promise<void> {
  const c = coById(companies, companyId);
  if (!c) return;
  const now = Date.now();
  // Close every open timer, not just one, so a second session can never run alongside.
  await Promise.all(sessions.filter((s) => !s.end).map((s) => stopTimer(s, now, "")));
  await db.collection("sessions").doc().set({
    company: c.name,
    companyId: c.id,
    date: today(),
    start: now,
    end: null,
    lastBeat: now,
    note: "",
    logged: false,
    stopReason: "",
  });
}

export async function stopTimer(s: Session, at: number, reason: string): Promise<void> {
  const end = Math.max(s.start + 1000, Math.min(at, Date.now()));
  await db.doc(`sessions/${s.id}`).update({ end, stopReason: reason || "" });
}

/** Move the running session's start: +N means "I started N minutes earlier", -N means later. */
export async function nudgeStart(sessions: Session[], min: number): Promise<string | void> {
  const r = running(sessions);
  if (!r) return;
  const now = Date.now();
  let start = r.start - min * 60000;
  if (start > now - 60000) return "Can't remove more time than the timer has run.";
  const prevEnd = Math.max(0, ...sessions.filter((s) => s.end && s.id !== r.id && s.end <= r.start).map((s) => s.end!));
  let moved = "";
  if (min > 0 && start < prevEnd) {
    start = prevEnd;
    moved = `Start moved back to when your last session ended.`;
  }
  if (start === r.start) return;
  await db.doc(`sessions/${r.id}`).update({ start });
  return moved || undefined;
}

export async function addSession(companies: Company[], date: string, companyId: string): Promise<void> {
  const c = coById(companies, companyId) ?? companies[0];
  if (!c) return;
  const now = new Date();
  const base = date === today() ? now.getTime() : atTime(date, "10:00");
  await db.collection("sessions").doc().set({
    company: c.name,
    companyId: c.id,
    date,
    start: base - 30 * 60000,
    end: base,
    lastBeat: base,
    note: "",
    logged: false,
    stopReason: "",
  });
}

export async function editSession(companies: Company[], sessions: Session[], id: string, field: string, value: string): Promise<string | void> {
  const s = sessions.find((x) => x.id === id);
  if (!s || s.logged) return;
  const patch: Record<string, unknown> = {};
  if (field === "company") {
    const c = coById(companies, value);
    if (!c) return;
    patch.company = c.name;
    patch.companyId = c.id;
  }
  if (field === "note") patch.note = value.slice(0, 500);
  if (field === "start" || field === "end") {
    if (!value) return;
    const t = atTime(s.date, value);
    const start = field === "start" ? t : s.start;
    const end = field === "end" ? t : s.end;
    if (end && end <= start) return "End must be after start.";
    if (!s.end && start > Date.now()) return "Start can't be in the future.";
    patch[field] = t;
  }
  await db.doc(`sessions/${id}`).update(patch);
}

export interface CommitGroup {
  companyId: string;
  company: string;
  ms: number;
  sess: Session[];
  notes: string[];
}

export function groups(sessions: Session[], date: string): CommitGroup[] {
  const by = new Map<string, CommitGroup>();
  for (const s of sessions.filter((x) => x.date === date && !x.logged && x.end).sort((a, b) => a.start - b.start)) {
    const g = by.get(s.companyId) ?? { companyId: s.companyId, company: s.company, ms: 0, sess: [], notes: [] };
    g.ms += s.end! - s.start;
    g.sess.push(s);
    if (s.note) g.notes.push(s.note);
    by.set(s.companyId, g);
  }
  return [...by.values()];
}

/** One worklog entry per company per day: a stable id so re-committing more of the same day merges rather than duplicates. */
export async function commitGroup(g: CommitGroup, date: string, notes: string, hourlyRate: number | null): Promise<void> {
  const min = round5(g.ms / 60000);
  if (min > 0) {
    await db.doc(`worklog/${date}-${g.companyId}`).set({
      companyId: g.companyId,
      company: g.company,
      date,
      start: Math.min(...g.sess.map((s) => s.start)),
      end: Math.max(...g.sess.map((s) => s.end!)),
      hours: Math.round((min / 60) * 100) / 100,
      notes: notes.slice(0, 1000),
      hourlyRate,
    });
  }
  const loggedHours = min / 60;
  await Promise.all(g.sess.map((s) => db.doc(`sessions/${s.id}`).update({ logged: true, loggedAt: Date.now(), loggedHours })));
}
