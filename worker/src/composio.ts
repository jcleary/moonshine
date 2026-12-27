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
  const res = await fetch(`https://backend.composio.dev/api/v3/tools/execute/${toolSlug}`, {
    method: "POST",
    headers: { "x-api-key": env.COMPOSIO_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ connected_account_id: connectedAccountId, arguments: args }),
  });
  return (await res.json()) as ComposioResult;
};

/** Gmail/Outlook both report a missing thread/message this way; treat it as already done, not a failure. */
export function isNotFound(result: ComposioResult): boolean {
  const text = `${result.error ?? ""} ${JSON.stringify(result.data ?? "")}`;
  return /not.?found|no longer exists|ErrorItemNotFound/i.test(text);
}
