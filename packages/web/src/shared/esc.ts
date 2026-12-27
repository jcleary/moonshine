// Escape untrusted text before interpolating it into innerHTML (CLAUDE.md
// "Escape all third-party text"). Ported from the legacy app's `esc()`.
const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function esc(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);
}
