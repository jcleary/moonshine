// Server-side read of settings/config (docs/CONFIG.md): the Worker loops
// over config.accounts to know which provider and Composio connected
// account to use for a given account key, instead of anything hard-coded.
import { parseConfig, type Config } from "@moonshine/shared";

export interface Env {
  DB: D1Database;
}

export async function loadConfig(env: Env): Promise<Config | null> {
  const row = await env.DB.prepare("SELECT data FROM docs WHERE collection = 'settings' AND id = 'config' AND deleted = 0").first<{ data: string }>();
  if (!row) return null;
  return parseConfig(JSON.parse(row.data));
}
