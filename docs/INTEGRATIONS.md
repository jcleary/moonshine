# Integrations

Every external call the legacy app makes, and what replaces it. In the new app **only the Worker talks to third parties**; the apps call the Worker. Composio is called over its REST API with a secret API key (`wrangler secret put COMPOSIO_API_KEY`). The briefing scheduled task (BRIEFING_TASK.md) is no exception: it reads mail and calendars through the Worker's own `list_inbox`/`list_invites` MCP tools, not by holding its own Composio connector.

**Nothing account-specific is hard-coded.** Which mailboxes and calendars exist, their email addresses, their Composio connected accounts, the FreeAgent subdomain and the client mapping all come from the user's config (`settings/config`, see CONFIG.md). Code loops over `config.accounts`.

## Account types (from config)

| Provider | Mail via Composio | Calendar via Composio |
|---|---|---|
| `gmail` (Gmail or Google Workspace) | `gmail` toolkit | `googlecalendar` toolkit |
| `outlook` (Microsoft 365) | `outlook` toolkit | `outlook` toolkit (calendar tools) |

Other services, if configured: `freeagent` (invoicing), `zoom` (briefing job only). Work Log is no longer an external integration: it's rolled into D1 (companies are `crm/{id}` company docs, hours are `worklog/`, see DATA_MODEL.md) and syncs like any other collection.

Keep each integration behind a small interface in the Worker (`MailProvider`, `CalendarProvider`, `InvoiceProvider`) so official Google/Microsoft APIs can replace Composio later.

## Actions the app performs (each becomes a Worker endpoint)

| Feature | Legacy call (for reference) | Notes |
|---|---|---|
| Archive email (Gmail account) | Gmail `unlabel_thread {threadId, labelIds:["INBOX"]}` or Composio `GMAIL_MODIFY_THREAD_LABELS`; undo adds INBOX back | per thread id; "not found" counts as done; with Composio check `error_count` in the response |
| Archive email (Outlook account) | Microsoft 365 `outlook_modify_labels {messageId, moveToFolderId:"archive"}` | a moved message gets a new id: "not found" counts as done; Undo only resets the app status |
| Reply to invite (Google calendar) | `respond_to_event {calendarId, eventId, responseStatus}` or Composio `GOOGLECALENDAR_PATCH_EVENT {calendar_id:"primary", event_id, rsvp_response}` | accepted / tentative / declined |
| Reply to invite (Outlook calendar) | `outlook_respond_to_event {eventId, response: accept|tentative|decline, sendResponse:true}` | |
| Today's meetings (Notes title) | list today's events in every configured calendar | skip all-day, cancelled, transparent/free, declined, out-of-office; Outlook returns local wall-clock time + IANA zone: convert. Cache 5 min |
| Invoice | Composio `FREEAGENT_LIST_CONTACTS {view:"clients"}`, `FREEAGENT_LIST_INVOICES {contact, view:"last_12_months", per_page:100, nested_invoice_items:true}`, `FREEAGENT_CREATE_INVOICE`, `FREEAGENT_UPDATE_INVOICE {id, invoice:{discount_percent, bank_account}}` | create doesn't accept discount/bank, so update after. Drafts only, emails off |
| Open email | AppleScript to reuse one Chrome tab (DESKTOP.md) | macOS only; Android opens the URL |

The Hours tab and "Commit timer hours" are no longer a Worker call: they read and write `crm/` company docs and `worklog/` docs through sync, same as every other collection.

## Invoice rules (from the legacy implementation)
- One invoice line per week (Mon–Sun). The line description comes from `config.freeagent.invoiceDefaults.itemDescription` (default `Week commencing {d}/{m}/{yyyy}`, no zero padding).
- A week counts as invoiced when any non-cancelled FreeAgent invoice for that contact has a line whose description matches that pattern for the week (be tolerant of small typos in old invoices, e.g. "commending"). Drafts count, so deleting a draft frees its weeks.
- Hours per week = sum over Work Log entries of `round(hours × 60)` minutes; quantity = minutes/60 to 8 dp; item_type "Hours".
- Unit price, whole-invoice discount, payment terms, comments, bank account and reminder setting are copied from the client's most recent invoice with hours lines. With no previous invoice: the Work Log rate, no discount, and the defaults in config.
- Re-check FreeAgent just before creating (no double billing). Show reference, total and a link `https://<config.freeagent.subdomain>.freeagent.com/invoices/<id>`.
- Load FreeAgent data only when the user clicks "Load weeks to invoice" (last 12 months).

## Client matching
Work Log company → FreeAgent contact: use `config.freeagent.clients[]` (`workLogCompanyId` → `contactName` or `contactUrl`). If a company has no entry, fall back to matching the organisation name (exact, or one starts with the other plus a space).
