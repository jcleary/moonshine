import { authenticateDevice, handleCreatePairCode, handlePairDevice } from "./auth.js";
import { handleRespondInvite } from "./calendar.js";
import { preflightResponse, withCors } from "./cors.js";
import { executeTool } from "./composio.js";
import { handleCreateInvoice, handleListContacts, handleListInvoices } from "./freeagent.js";
import { handleArchiveEmail } from "./mail.js";
import { handleMcp } from "./mcp.js";
import { handleTodaysMeetings } from "./meetings.js";
import { handlePull, handlePush } from "./sync.js";
import type { Env as AuthEnv } from "./auth.js";
import type { Env as CalendarEnv } from "./calendar.js";
import type { Env as FreeAgentEnv } from "./freeagent.js";
import type { Env as MailEnv } from "./mail.js";
import type { Env as McpEnv } from "./mcp.js";
import type { Env as MeetingsEnv } from "./meetings.js";
import type { Env as SyncEnv } from "./sync.js";

export interface Env extends AuthEnv, SyncEnv, MailEnv, CalendarEnv, MeetingsEnv, FreeAgentEnv, McpEnv {}

async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);

  if (url.pathname === "/health") {
    return Response.json({ ok: true });
  }
  if (url.pathname === "/auth/pair-code" && request.method === "POST") {
    return handleCreatePairCode(request, env);
  }
  if (url.pathname === "/auth/device" && request.method === "POST") {
    return handlePairDevice(request, env);
  }

  const deviceId = await authenticateDevice(request, env);
  if (!deviceId) return Response.json({ error: "unauthorized" }, { status: 401 });

  if (url.pathname === "/sync" && request.method === "GET") {
    return handlePull(request, env);
  }
  if (url.pathname === "/sync" && request.method === "POST") {
    return handlePush(request, env);
  }
  if (url.pathname === "/mail/archive" && request.method === "POST") {
    return handleArchiveEmail(request, env, executeTool);
  }
  if (url.pathname === "/calendar/respond" && request.method === "POST") {
    return handleRespondInvite(request, env, executeTool);
  }
  if (url.pathname === "/calendar/today" && request.method === "GET") {
    return handleTodaysMeetings(request, env, executeTool);
  }
  if (url.pathname === "/freeagent/contacts" && request.method === "GET") {
    return handleListContacts(request, env, executeTool);
  }
  if (url.pathname === "/freeagent/invoices" && request.method === "GET") {
    return handleListInvoices(request, env, executeTool);
  }
  if (url.pathname === "/freeagent/invoices" && request.method === "POST") {
    return handleCreateInvoice(request, env, executeTool);
  }
  if (url.pathname === "/mcp") {
    return handleMcp(request, env, executeTool);
  }

  return Response.json({ error: "not found" }, { status: 404 });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") return preflightResponse();
    return withCors(await handle(request, env));
  },
} satisfies ExportedHandler<Env>;
