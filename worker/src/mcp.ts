// Remote MCP endpoint for the morning briefing scheduled task (BRIEFING_TASK.md
// "New setup (phase 5)"): get_config, get_doc, put_doc, list_docs, limited to
// days/ and todos/ (plus reading settings/config). Stateless: a fresh
// McpServer and transport per request, same as any other Worker handler.
// Auth is the same per-device bearer token as every other route (index.ts
// checks it before routing here) — the scheduled task pairs like any device.
import { McpServer } from "@modelcontextprotocol/server";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import { z } from "zod";
import { listInbox, listInvites, type Env as BriefingEnv } from "./briefing.js";
import { type ComposioClient } from "./composio.js";
import { loadConfig, type Env as ConfigEnv } from "./config.js";

export interface Env extends ConfigEnv, BriefingEnv {
  DB: D1Database;
}

const ALLOWED_COLLECTIONS = ["days", "todos"] as const;
type AllowedCollection = (typeof ALLOWED_COLLECTIONS)[number];

function splitPath(path: string): { collection: AllowedCollection; id: string } | null {
  const i = path.indexOf("/");
  if (i < 0) return null;
  const collection = path.slice(0, i);
  const id = path.slice(i + 1);
  if (!id || !(ALLOWED_COLLECTIONS as readonly string[]).includes(collection)) return null;
  return { collection: collection as AllowedCollection, id };
}

function text(value: unknown, isError = false) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value) }], isError };
}

function buildServer(env: Env, execute: ComposioClient): McpServer {
  const server = new McpServer({ name: "moonshine", version: "1.0.0" });

  server.registerTool(
    "get_config",
    { description: "Read settings/config: owner, timezone, aliases, mail/calendar accounts, FreeAgent clients.", inputSchema: z.object({}) },
    async () => text(await loadConfig(env)),
  );

  server.registerTool(
    "list_inbox",
    {
      description:
        "Mail still in the inbox, received since the given time, across every configured mail account. Moonshine does the Composio call; this never needs its own Composio connector. Pass gmailQuery for a one-off raw Gmail search instead (e.g. chat-notification emails: 'from:chat-noreply@google.com -in:inbox') — applies to gmail accounts only, outlook accounts are skipped for that call.",
      inputSchema: z.object({
        since: z.string().describe("ISO 8601 timestamp; only mail received at or after this instant is returned, unless gmailQuery is given"),
        gmailQuery: z.string().optional(),
      }),
    },
    async ({ since, gmailQuery }) => {
      const config = await loadConfig(env);
      if (!config) return text([]);
      const sinceMs = Date.parse(since);
      if (isNaN(sinceMs)) return text({ error: "since must be a valid ISO 8601 timestamp" }, true);
      return text(await listInbox(config, sinceMs, env, execute, gmailQuery));
    },
  );

  server.registerTool(
    "list_invites",
    {
      description:
        "Every calendar event (not just ones needing a reply) in the next N days, across every configured calendar, with each event's responseStatus (needsAction/accepted/declined/tentative/organizer/none). Use this to work out which invites need a reply and whether they clash with anything already accepted.",
      inputSchema: z.object({ days: z.number().optional().describe("how many days ahead to look; default 21") }),
    },
    async ({ days }) => {
      const config = await loadConfig(env);
      if (!config) return text([]);
      return text(await listInvites(config, days ?? 21, env, execute));
    },
  );

  server.registerTool(
    "get_doc",
    { description: "Read one document by path, e.g. days/2026-12-18. Limited to days/ and todos/.", inputSchema: z.object({ path: z.string() }) },
    async ({ path }) => {
      const parts = splitPath(path);
      if (!parts) return text({ error: "path must be days/<id> or todos/<id>" }, true);
      const row = await env.DB.prepare("SELECT data, deleted FROM docs WHERE collection = ? AND id = ?")
        .bind(parts.collection, parts.id)
        .first<{ data: string; deleted: number }>();
      return text(row && row.deleted === 0 ? JSON.parse(row.data) : null);
    },
  );

  server.registerTool(
    "put_doc",
    {
      description: "Create or update a document. Limited to days/ and todos/. Last-write-wins: ignored if updated_at is older than what's stored.",
      inputSchema: z.object({ path: z.string(), data: z.record(z.string(), z.any()), updated_at: z.number().optional() }),
    },
    async ({ path, data, updated_at }) => {
      const parts = splitPath(path);
      if (!parts) return text({ error: "path must be days/<id> or todos/<id>" }, true);
      const updatedAt = updated_at ?? Date.now();
      let seq = (await env.DB.prepare("SELECT v FROM meta WHERE k = 'seq'").first<{ v: number }>())?.v ?? 0;
      seq += 1;
      const result = await env.DB.prepare(
        `INSERT INTO docs (collection, id, data, updated_at, deleted, seq) VALUES (?, ?, ?, ?, 0, ?)
         ON CONFLICT (collection, id) DO UPDATE SET
           data = excluded.data, updated_at = excluded.updated_at, deleted = 0, seq = excluded.seq
         WHERE excluded.updated_at >= docs.updated_at`,
      )
        .bind(parts.collection, parts.id, JSON.stringify(data), updatedAt, seq)
        .run();
      if (result.meta.changes > 0) await env.DB.prepare("UPDATE meta SET v = ? WHERE k = 'seq'").bind(seq).run();
      return text({ written: result.meta.changes > 0 });
    },
  );

  server.registerTool(
    "list_docs",
    { description: "List documents in a collection (days or todos), optionally only those changed since a sequence number.", inputSchema: z.object({ collection: z.enum(ALLOWED_COLLECTIONS), since: z.number().optional() }) },
    async ({ collection, since }) => {
      const result = await env.DB.prepare("SELECT id, data, updated_at, seq FROM docs WHERE collection = ? AND deleted = 0 AND seq > ? ORDER BY seq")
        .bind(collection, since ?? 0)
        .all<{ id: string; data: string; updated_at: number; seq: number }>();
      return text(result.results.map((r) => ({ id: r.id, data: JSON.parse(r.data), updatedAt: r.updated_at, seq: r.seq })));
    },
  );

  return server;
}

/** `ALL /mcp`: a fresh stateless transport per request (the SDK forbids reusing one across requests). */
export async function handleMcp(request: Request, env: Env, execute: ComposioClient): Promise<Response> {
  // enableJsonResponse: a Worker can't hold an SSE stream open across a request.
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  const server = buildServer(env, execute);
  await server.connect(transport);
  return transport.handleRequest(request);
}
