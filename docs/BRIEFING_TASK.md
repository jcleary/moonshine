# Morning briefing job

In the legacy setup a **Claude scheduled task** (weekdays, early morning, user's timezone) reads every configured inbox and calendar, then writes `days/YYYY-MM-DD` (and meeting to-dos into `todos/`). It never sends email, responds to invites or changes email. Its prompt lives in the user's claude.ai scheduled tasks; it should be written against the config (accounts, owner name, client list) rather than hard-coding addresses.

## Steps the prompt follows
1. **Dates:** window from 07:00 on the previous working day (Monday: from Friday) until now; a `covers` label such as "Fri 27 – Mon 30 Nov".
2. **Stop if `days/TODAY` exists.**
3. **Inboxes:** for each configured mail account, mail still in the inbox and received in the window.
4. **Chat notification emails** (optional): e.g. Google Chat mention emails (`from:chat-noreply@google.com`, not in:inbox), one item per space (Reply if someone asked the owner something, else FYI).
5. **Ops mail** (service and admin notices): an item of its own only if urgent (limit hit, payment failed, security alert, deadline within 7 days); the rest goes into that account's Low group. **Mondays:** one "Ops" item per client in `config.briefing.opsGroups` for the past 7 days, with sections Needs a decision / Coming up / Security / For the record.
6. **Meeting summaries → to-dos:** meeting-notes documents (e.g. Google Meet "Notes by Gemini") → the owner's actions (matched on `config.owner.aliases`) become `todos/mtg-<slug>-<yyyymmdd>-<n>` with `meeting`, plus one FYI item. Zoom's API doesn't return summary text, so for Zoom it adds a "summary ready" FYI item linking to the Zoom summary page.
7. **Invites** needing a reply in the next 21 days across every configured calendar, with clash detection → `Schedule` items with an `invite` object.
8. **Everything else** → items, one per thing the owner needs to know or do; ordering Ops, Reply/Decide, Schedule, Check, FYI, Low; plain British English, no em dashes; never invent ids.
9. **Write** `days/TODAY` (set); to-dos one at a time, never overwriting.
10. **Connector failure:** retry once, then add a "Briefing incomplete" Check item.

Item and invite shapes: see DATA_MODEL.md.

## New setup (phase 5)
- The Worker serves a small **MCP endpoint** (Cloudflare remote MCP) with token auth, added to claude.ai as a custom connector, exposing `get_config()`, `get_doc(path)`, `put_doc(path, data, updated_at)` (through the same LWW/seq logic as sync), `list_docs(collection, since?)` (limited to `days/`, `todos/` and reading `settings/config`), and two mail/calendar reads: `list_inbox(since)` and `list_invites(days?)`.
- `list_inbox`/`list_invites` are the Worker's own Composio calls (same client `mail.ts`/`calendar.ts` use for archive/RSVP), normalised across Gmail/Outlook/Google Calendar. The scheduled task still does all the judgement (urgency, ops-mail detection, which invites need a reply, clash detection) — it just gets raw mail/events from Moonshine instead of fetching them itself, so **only Moonshine needs a Composio connection; the scheduled task needs none of its own.**
- This matches CLAUDE.md's original decision ("every external call via Composio, called only from the Worker") — the scheduled task calling Composio directly for mail/calendar was a stopgap from before these two tools existed.
- The scheduled task prompt calls `get_config()` first and reads accounts, owner and clients from it.
- Alternative: a Worker cron that calls the Anthropic API directly. More work, as it would rebuild the orchestration the scheduled task gives for free.
