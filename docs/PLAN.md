# Migration plan – Moonshine (formerly Daily Desk) to Tauri 2 + Cloudflare

Single user. The legacy claude.ai artifact stays live until phase 7.

## Decisions

| Topic | Decision |
|---|---|
| Shell | Tauri 2: macOS (Apple Silicon) and Android, one shared web front end |
| Back end | Cloudflare Worker (TypeScript) + D1, Workers Free plan |
| Offline | Everything works offline from a local SQLite copy; outbox + sync |
| Sync | Poll every 60 s while visible; immediately on focus/unlock/wake/resume and after writes; paused in background. Last write wins per document; tombstones for deletes |
| Email + calendar | Composio (REST, from the Worker), for every account listed in config (Gmail / Google Workspace and Microsoft 365) |
| FreeAgent, Zoom | Composio |
| Personal settings | `settings/config` in the database, edited in Settings; nothing personal in the repo (CONFIG.md) |
| Auth | Per-device bearer tokens, stored in Keychain/Keystore |
| Briefing | Still written by a Claude scheduled task, through an MCP endpoint served by the Worker (BRIEFING_TASK.md) |
| Licence | MIT |

## Open decisions (ask the owner at the phase that needs them)

1. ~~**Work Log**~~ **Decided:** move Work Log entries and companies into D1 and retire the external MCP connector. Companies are `crm/{id}` company docs (an `onTimer` checkbox controls whether they show in the time tracker) and hours become `worklog/{id}` docs, synced like any other collection — no Worker integration endpoint needed, and the Hours tab works fully offline. See docs/DATA_MODEL.md. Imported in phase 1 (`scripts/import`), ported in phase 2.
2. **Composio connections:** every account in config needs a Composio connection (mail and calendar). Some may still be on claude.ai's built-in connectors; connect them in Composio before phase 4.
3. **Code signing:** Apple Developer ID for notarised macOS builds (otherwise right-click to open and re-allow permissions on every update). Google Play or side-loaded APK for Android.

## Phases

### Phase 0: Repo, config and data
- Create the monorepo (CLAUDE.md layout) with `.gitignore` covering `private/`, `data/*.json`, `config.local.json`, `.dev.vars`.
- Owner unzips the private pack into `private/`, exports data (Today tab → **Export all data (JSON)** in the legacy app) into `data/`, and fills in `config.local.json` from `config.example.json`.
- **Done when:** the repo builds an empty Vite page and an empty Worker; `git status` shows no private files.

### Phase 1: Worker, D1, config and sync
- D1 schema and migrations from `DATA_MODEL.md` (`docs` table + `meta`, `devices`, `pairing_codes`).
- Endpoints: `POST /auth/pair-code` (admin secret → one-time code), `POST /auth/device` (code → device id + bearer token), `GET /sync?since=<seq>&limit=500`, `POST /sync` (batch of upserts and tombstones), `GET /health`.
- Config schema (zod) in `packages/shared`; `settings/config` doc.
- Import script (`scripts/import`): loads the export JSON (preserving ids and `updatedAt`), `config.local.json`, and — now that Work Log is decided (open decision 1) — an optional `data/worklog-export.json` into `crm/` company docs and `worklog/` docs.
- **Done when:** import round-trips every collection; an empty pull reads ≤ 2 D1 rows (`meta.rows_read`); LWW and tombstone tests pass; no endpoint scans a whole table.

### Phase 2: Front end port (web, in a browser against the Worker)
- Split the legacy file into Vite + TS modules per area: briefing, todos, board, timer, times, hours, invoice, notes, people, settings (new), shared (picker, toasts, design tokens).
- Replace `claude.use('db')` with the local-store client (IndexedDB in the browser for now; SQLite in Tauri in phase 3) and the sync engine.
- Replace every hard-coded account, address, label and FreeAgent value with config lookups. Add a **Settings** screen to edit config.
- Port the legacy test scenarios to Vitest + Testing Library with fictional fixtures.
- **Done when:** all ported scenarios pass; offline then reconnect syncs correctly; two browser windows converge within 60 s; `grep` finds no personal data in the repo.

### Phase 3: macOS app
- Tauri 2 shell; local SQLite via the SQL plugin; tokens in Keychain.
- Port desktop features from `DESKTOP.md`: menu bar timer, autostart, sleep/lock/idle stop, bring to front on unlock, Chrome tab reuse, notifications, drag region, app icon.
- **Done when:** the timer stops on sleep/lock/idle and offers Resume; the menu bar shows the running timer; the app works with Wi-Fi off and syncs on reconnect.

### Phase 4: Integrations through the Worker
- Composio client in the Worker (API key as a secret; connected account ids from config). Endpoints: archive/unarchive email, respond to invite, today's meetings, Work Log hours (or D1, per open decision 1), FreeAgent contacts/invoices/create/update.
- Offline: queue "archive" and "respond" in the outbox, show them as pending, run on reconnect. FreeAgent and Hours need a connection (show "offline").
- **Done when:** every action in `INTEGRATIONS.md` works for every configured account; failures show a clear message and never lose a queued action.

### Phase 5: Briefing job
- Worker MCP endpoint (`get_config`, `get_doc`, `put_doc`, `list_docs`) with a token, added to claude.ai as a custom connector.
- Update the scheduled task prompt (BRIEFING_TASK.md) to read config and write through it.
- **Done when:** a weekday run writes `days/YYYY-MM-DD` and meeting to-dos that appear in the app.

### Phase 6: Android — done for now
- Tauri Android build with the existing phone layouts. No desktop-only features.
- **Done when:** installs on the owner's phone, works offline, syncs with the Mac.
- A debug APK builds and installs; device-token storage uses the real Android Keystore (not a mock). Not rebuilt since (doesn't have any work done on macOS after that build, CRM tags and the listener-leak fix included) and offline sync with the Mac hasn't been verified on a real install. Deferred: the owner will ask for a fresh APK when ready to put it back on the phone.

### Phase 7: Switch over
- Final export from the artifact, re-import (or a delta), move the briefing task, a week of daily use, then retire the artifact.

## Cost guardrails (Workers Free plan)
- Free plan: 100,000 Worker requests/day; D1 5M rows read and 100K rows written/day per account; over the limit, queries fail (no charge) until 00:00 UTC.
- Expected use: ~2–3k requests/day. Keep it that way: 60 s polling only while visible, index on `seq`, batch pushes, no scans.
