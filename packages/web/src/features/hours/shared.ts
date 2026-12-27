// Hours ledger data shape and pure helpers (private/legacy/index.html's H
// object and its helpers, lines ~1360-1422). Reads worklog/{id} docs
// directly from the local store instead of the old Work Log MCP connector
// (DATA_MODEL.md "Commit timer hours" writes worklog/{id} instead of
// calling log_time).
import { pad } from "../../shared/date.js";
import { db } from "../../store/localdb.js";

export interface WorklogEntry {
  id: string;
  companyId: string;
  company: string;
  date: string;
  start?: string;
  end?: string;
  hours: number;
  notes?: string;
  hourlyRate: number | null;
}

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export const isoOf = (y: number, m: number, d: number): string => `${y}-${pad(m + 1)}-${pad(d)}`;
export const parseIso = (s: string): Date => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y!, m! - 1, d!);
};
export const fmtDate = (s: string): string => {
  const d = parseIso(s);
  return `${d.getDate()} ${MONTHS[d.getMonth()]!.slice(0, 3)} ${d.getFullYear()}`;
};
export const hhmm = (h: number): string => {
  let m = Math.round((Number(h) || 0) * 60);
  const neg = m < 0;
  m = Math.abs(m);
  return `${neg ? "-" : ""}${Math.floor(m / 60)}:${pad(m % 60)}`;
};
export const money = (n: number): string => `£${Number(n).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const addMin = (t: string, mins: number): string => {
  const [a, b] = t.split(":").map(Number);
  let x = (((a! * 60 + b! + mins) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(x / 60))}:${pad(x % 60)}`;
};
export const nowHM = (): string => {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export function amount(e: WorklogEntry): number {
  return e.hourlyRate == null ? 0 : Math.round(e.hours * e.hourlyRate * 100) / 100;
}

export function watchWorklog(onNext: (entries: WorklogEntry[]) => void): () => void {
  return db.collection("worklog").onSnapshot((snap) => onNext(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WorklogEntry, "id">) }))));
}

export async function addEntry(e: Omit<WorklogEntry, "id">): Promise<void> {
  await db.collection("worklog").doc().set(e as unknown as Record<string, unknown>);
}

export async function updateEntry(id: string, patch: Partial<WorklogEntry>): Promise<void> {
  await db.doc(`worklog/${id}`).update(patch as Record<string, unknown>);
}

export async function deleteEntry(id: string): Promise<void> {
  await db.doc(`worklog/${id}`).delete();
}

/** Every month that has an entry, plus the current month, newest first. */
export function periods(entries: WorklogEntry[]): Array<[number, number]> {
  const now = new Date();
  let minY = now.getFullYear();
  let minM = now.getMonth();
  for (const e of entries) {
    const d = parseIso(e.date);
    if (d.getFullYear() < minY || (d.getFullYear() === minY && d.getMonth() < minM)) {
      minY = d.getFullYear();
      minM = d.getMonth();
    }
  }
  const out: Array<[number, number]> = [];
  let y = now.getFullYear();
  let m = now.getMonth();
  while (y > minY || (y === minY && m >= minM)) {
    out.push([y, m]);
    if (--m < 0) {
      m = 11;
      y--;
    }
  }
  return out;
}

export function toCsv(entries: WorklogEntry[]): string {
  const cell = (v: unknown): string => {
    const s = v == null ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = ["date,company,start,end,hours,notes,hourly_rate,amount"].concat(
    entries
      .slice()
      .sort((a, b) => (a.date + (a.start || "")).localeCompare(b.date + (b.start || "")))
      .map((e) => [e.date, e.company, e.start, e.end, e.hours, e.notes, e.hourlyRate == null ? "" : e.hourlyRate.toFixed(2), amount(e).toFixed(2)].map(cell).join(",")),
  );
  return lines.join("\n") + "\n";
}

export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
