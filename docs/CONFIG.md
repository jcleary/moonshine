# Configuration

Everything personal lives in configuration, never in code, tests or docs.

| What | Where |
|---|---|
| Accounts, email addresses, Composio connected accounts, owner name, timezone, FreeAgent subdomain, client mapping, invoice defaults | `settings/config` document in the app's database (synced, editable in **Settings** in the app). First set from a local `config.json`. |
| Secrets: Composio API key, device-token signing secret, MCP token | Cloudflare secrets (`wrangler secret put …`); local dev in `worker/.dev.vars` (gitignored) |
| Device-only preferences (filters, last tab, Chrome tab id) | local storage on the device |

`config.example.json` in the repo root shows the shape with made-up values. Copy it to `config.local.json` (gitignored), fill it in, and import it with the setup script or paste it into Settings.

## Fields

```jsonc
{
  "owner": {
    "name": "Alex Example",          // used by the briefing to spot your action items
    "aliases": ["Alex", "AE"],
    "timezone": "Europe/London"
  },
  "accounts": [                       // one per mailbox; key is stored on briefing items (source) and invites (cal)
    {
      "key": "personal", "label": "Personal",
      "provider": "gmail",            // gmail | outlook
      "email": "alex@example.com",
      "composio": { "mail": "<connected account id>", "calendar": "<connected account id>" },
      "calendarId": "primary",
      "webMailUrl": "https://mail.google.com/mail/?authuser={email}#all/{threadId}"
    }
  ],
  "freeagent": {
    "subdomain": "yourcompany",       // https://yourcompany.freeagent.com
    "composio": "<connected account id>",
    "clients": [ { "workLogCompanyId": 1, "contactName": "Client A Ltd" } ],
    "invoiceDefaults": {
      "paymentTermsDays": 14,
      "comments": "Professional services",
      "itemDescription": "Week commencing {d}/{m}/{yyyy}"
    }
  },
  "briefing": {
    "opsGroups": ["Client A", "Client B", "Own company and personal"],
    "chatSpaces": ["Team space"]
  },
  "notes": { "meetingLookaheadMinutes": 10 },
  "timer": { "idleMinutes": 10 },
  "chrome": { "reuseTab": true }
}
```

## Rules for contributors
- No real names, email addresses, company names, ids or rates in code, tests, fixtures, screenshots or docs. Use `example.com` addresses and "Client A / Client B".
- Read config through one typed module (`packages/shared/config.ts`) with defaults; validate it (e.g. zod) and show a clear Settings error if something required is missing.
- Rates and discounts are never configured: they come from the client's previous FreeAgent invoice.
