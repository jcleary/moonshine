// Generic Composio REST client (INTEGRATIONS.md: "Composio is called over
// its REST API with a secret API key"). Every integration calls a single
// tool through this, so a provider swap later only touches this file.
export interface Env {
  COMPOSIO_API_KEY: string;
}

export interface ComposioResult {
  successful: boolean;
  data: unknown;
  error: string | null;
}

export type ComposioClient = (toolSlug: string, connectedAccountId: string, args: Record<string, unknown>, env: Env) => Promise<ComposioResult>;

export const executeTool: ComposioClient = async (toolSlug, connectedAccountId, args, env) => {
  // v3.1, not v3: v3 pins tools to their oldest version by default, and
  // some (OUTLOOK_MOVE_MESSAGE included) 404 as "not found" under it. v3.1
  // defaults to the latest version with no extra parameter needed.
  const res = await fetch(`https://backend.composio.dev/api/v3.1/tools/execute/${toolSlug}`, {
    method: "POST",
    headers: { "x-api-key": env.COMPOSIO_API_KEY, "Content-Type": "application/json" },
    // user_id is required even with an explicit connected_account_id.
    // shortcut: hardcoded because every account in this Composio project
    // shares one user_id (confirmed via GET /connected_accounts); move to
    // config if the project ever has more than one.
    body: JSON.stringify({
      connected_account_id: connectedAccountId,
      user_id: "pg-test-63089268-5be3-40e9-8a7c-1bfbc0704f96",
      arguments: args,
    }),
  });
  return (await res.json()) as ComposioResult;
};

/** Gmail/Outlook both report a missing thread/message this way; treat it as already done, not a failure. */
export function isNotFound(result: ComposioResult): boolean {
  const text = `${result.error ?? ""} ${JSON.stringify(result.data ?? "")}`;
  return /not.?found|no longer exists|ErrorItemNotFound/i.test(text);
}
