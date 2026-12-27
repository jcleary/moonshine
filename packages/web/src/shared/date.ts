// Generic date/time helpers shared by Today, Board, Timer and Hours
// (private/legacy/index.html lines ~661-670).
export const pad = (n: number): string => String(n).padStart(2, "0");
export const ymd = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = (): string => ymd(new Date());
export const parseYmd = (s: string): Date => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y!, m! - 1, d!);
};
export function dayName(d: Date | string, long = false): string {
  const date = typeof d === "string" ? parseYmd(d) : d;
  return date.toLocaleDateString("en-GB", long ? { weekday: "long", day: "numeric", month: "long" } : { weekday: "short", day: "numeric", month: "short" });
}
export const atTime = (date: string, hhmm: string): number => {
  const [h, m] = hhmm.split(":").map(Number);
  const d = parseYmd(date);
  d.setHours(h!, m!, 0, 0);
  return d.getTime();
};
export const clockOf = (ms: number): string => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const hm = (ms: number): string => {
  const m = Math.max(0, Math.round(ms / 60000));
  return `${Math.floor(m / 60)}h ${pad(m % 60)}m`;
};
export const hms = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
};
export const round5 = (min: number): number => Math.round(min / 5) * 5;
