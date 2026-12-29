// Archive email (INTEGRATIONS.md "Archive email"). One endpoint for every
// configured account: branch on the account's provider, not its key.
import type { Account, Config } from "@moonshine/shared";
import { isNotFound, type ComposioClient, type Env as ComposioEnv } from "./composio.js";
import { loadConfig, type Env as ConfigEnv } from "./config.js";

export interface Env extends ComposioEnv, ConfigEnv {}

async function archiveGmail(ids: string[], undo: boolean, connectedAccountId: string, env: Env, execute: ComposioClient): Promise<void> {
  for (const threadId of ids) {
    const result = await execute(
      "GMAIL_MODIFY_THREAD_LABELS",
      connectedAccountId,
      undo ? { thread_id: threadId, add_label_ids: ["INBOX"] } : { thread_id: threadId, remove_label_ids: ["INBOX"] },
      env,
    );
    if (!result.successful && !isNotFound(result)) {
      console.error("Gmail archive result", JSON.stringify(result));
      throw new Error(typeof result.error === "string" ? result.error : "Gmail didn't confirm the change");
    }
  }
}

async function archiveOutlook(ids: string[], undo: boolean, connectedAccountId: string, env: Env, execute: ComposioClient): Promise<void> {
  // Outlook gives a message a new id when it moves, so there's no way back
  // from here once it's archived: undo only resets the app's own status.
  if (undo) return;
  for (const messageId of ids) {
    const result = await execute("OUTLOOK_MOVE_MESSAGE", connectedAccountId, { message_id: messageId, destination_id: "archive" }, env);
    if (!result.successful && !isNotFound(result)) {
      console.error("Outlook archive result", JSON.stringify(result));
      throw new Error(typeof result.error === "string" ? result.error : "Outlook didn't confirm the move");
    }
  }
}

function findAccount(config: Config, key: string): Account | undefined {
  return config.accounts.find((a) => a.key === key);
}

/** `POST /mail/archive` `{ accountKey, ids, undo? }`. `ids` are Gmail thread ids or Outlook message ids. */
export async function handleArchiveEmail(request: Request, env: Env, execute: ComposioClient): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { accountKey?: string; ids?: string[]; undo?: boolean } | null;
  if (!body?.accountKey || !Array.isArray(body.ids) || body.ids.length === 0) {
    return Response.json({ error: "accountKey and ids required" }, { status: 400 });
  }

  const config = await loadConfig(env);
  const account = config && findAccount(config, body.accountKey);
  if (!account) return Response.json({ error: "unknown account" }, { status: 400 });

  try {
    if (account.provider === "gmail") await archiveGmail(body.ids, !!body.undo, account.composio.mail, env, execute);
    else await archiveOutlook(body.ids, !!body.undo, account.composio.mail, env, execute);
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "archive failed" }, { status: 502 });
  }
}
