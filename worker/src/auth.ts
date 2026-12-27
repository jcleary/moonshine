// Per-device bearer tokens (docs/CONFIG.md "Auth"). A device pairs once with
// a short-lived one-time code, gets a token, and sends it as
// `Authorization: Bearer <token>` on every later request.

export interface Env {
  DB: D1Database;
  ADMIN_SECRET: string;
}

const PAIR_CODE_TTL_MS = 10 * 60 * 1000;

function randomToken(bytes = 32): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Requires `Authorization: Bearer <ADMIN_SECRET>`; issues a one-time pairing code. */
export async function handleCreatePairCode(request: Request, env: Env): Promise<Response> {
  const auth = request.headers.get("Authorization") ?? "";
  if (auth !== `Bearer ${env.ADMIN_SECRET}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const code = randomToken(16);
  const expiresAt = Date.now() + PAIR_CODE_TTL_MS;
  await env.DB.prepare("INSERT INTO pairing_codes (code, expires_at) VALUES (?, ?)").bind(code, expiresAt).run();
  return Response.json({ code, expiresAt });
}

/** Exchanges a one-time code for a device id and bearer token. */
export async function handlePairDevice(request: Request, env: Env): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { code?: string; name?: string } | null;
  if (!body?.code) return Response.json({ error: "code required" }, { status: 400 });

  const row = await env.DB.prepare("SELECT expires_at FROM pairing_codes WHERE code = ?").bind(body.code).first<{
    expires_at: number;
  }>();
  if (!row) return Response.json({ error: "invalid code" }, { status: 401 });
  await env.DB.prepare("DELETE FROM pairing_codes WHERE code = ?").bind(body.code).run();
  if (row.expires_at < Date.now()) return Response.json({ error: "code expired" }, { status: 401 });

  const deviceId = crypto.randomUUID();
  const token = randomToken();
  const tokenHash = await sha256Hex(token);
  const now = Date.now();
  await env.DB.prepare(
    "INSERT INTO devices (id, name, token_hash, created_at, last_seen) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(deviceId, body.name ?? "", tokenHash, now, now)
    .run();

  return Response.json({ deviceId, token });
}

/** Verifies the bearer token on every other request; updates `last_seen`. */
export async function authenticateDevice(request: Request, env: Env): Promise<string | null> {
  const auth = request.headers.get("Authorization") ?? "";
  const match = /^Bearer (.+)$/.exec(auth);
  if (!match) return null;
  const tokenHash = await sha256Hex(match[1]);
  const row = await env.DB.prepare("SELECT id FROM devices WHERE token_hash = ?").bind(tokenHash).first<{
    id: string;
  }>();
  if (!row) return null;
  await env.DB.prepare("UPDATE devices SET last_seen = ? WHERE id = ?").bind(Date.now(), row.id).run();
  return row.id;
}
