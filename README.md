# Moonshine

A single-user productivity app for people who juggle several clients: a morning email briefing across several inboxes, a to-do list and board, a time tracker that stops when you step away, hours and FreeAgent invoicing, meeting notes named after your calendar, and a light CRM. Native on macOS and Android (Tauri 2), synced through Cloudflare Workers + D1, offline-first.

This repository is being rebuilt from a working prototype with Claude Code. Start with `CLAUDE.md` and `docs/PLAN.md`.

## Docs
- `docs/PLAN.md`: decisions, open questions and phases.
- `docs/SPEC.md`: what every screen does.
- `docs/DATA_MODEL.md`: collections, D1 schema, sync protocol.
- `docs/CONFIG.md`: personal configuration (accounts, owner, FreeAgent) and secrets.
- `docs/INTEGRATIONS.md`: Composio and FreeAgent calls (Work Log is now local, see DATA_MODEL.md).
- `docs/DESKTOP.md`: macOS-only features and their Tauri port.
- `docs/BRIEFING_TASK.md`: the morning briefing job.

## Getting started (owner)
1. Unzip this pack into a new GitHub repo (public is fine; nothing personal is in it).
2. Unzip the **private pack** into `private/` (gitignored): it holds the legacy app, its tests and a filled-in `config.local.json` to move to the repo root.
3. In the legacy app, Today tab, click **Export all data (JSON)** and move the file into `data/` (gitignored).
4. Install Node 22+, Rust (rustup), Xcode, Android Studio (phase 6) and `npm i -g wrangler`; run `wrangler login`.
5. Before phase 4: connect every account from your config in Composio and create a Composio API key.
6. Run `claude` in the repo: "Read CLAUDE.md and docs/PLAN.md, then do phase 0 and phase 1."

## Running locally (phase 0/1)
1. `npm install` at the repo root (npm workspaces: `packages/shared`, `packages/web`, `worker`, `scripts/import`).
2. `npm run build` and `npm run test` run every workspace's type check and Vitest suite.
3. `cp worker/.dev.vars.example worker/.dev.vars` and set a real `ADMIN_SECRET` (used to issue device-pairing codes; never commit this file).
4. `cd worker && npx wrangler d1 migrations apply moonshine --local` creates the local D1 schema (no Cloudflare account or network needed).
5. Copy `private/config.local.json` to the repo root and `npm run import:data` to load it (and `data/daily-desk-export-*.json`, if present) into that local database. Add `-- --remote` to import into the real deployed database instead (via `wrangler d1 execute --remote`, since D1 has no remote binding for scripts to write through directly) — a deliberate step against real data, same caution as deploying.
6. `cd worker && npx wrangler dev` serves `/health`, `/auth/pair-code`, `/auth/device`, `/sync` against the local database.

Creating the real Cloudflare D1 database (`wrangler d1 create`) and deploying the Worker are separate, deliberate steps — ask before doing either.

## Status (phases 0–5 complete, phase 6 in progress)
The Worker is deployed to Cloudflare. The web app (`packages/web`) is a Vite + TS port of the legacy single file, sharing one local-first store and sync engine (`src/store/`): IndexedDB in a browser, SQLite (via the Tauri SQL plugin) inside the desktop app.

- **Ported (phase 2):** device pairing, Settings (edit `settings/config` as JSON, manage companies), Today's to-do list and email briefing card (reads `days/{date}`, written by the phase 5 job), Board (kanban, tags, search, drag-and-drop), the time tracker (start/stop, nudge, Edit times, Review & commit into `worklog`), Hours (stats, calendar, log/edit/delete entries, CSV export), Notes (list, search, autosave, linking to people/companies), People/CRM (people and companies, connections between them, linked meeting notes).
- **Ported (phase 3, `apps/desktop`):** the Tauri 2 shell (window, real app icon, draggable header); the local store moved from IndexedDB to SQLite; the device token moved from localStorage to the Keychain; the menu bar timer (start/stop per company, bring the window forward); sleep/lock/idle auto-stop with a Resume prompt and bringing the window forward on unlock; reusing one Chrome tab for briefing email links; a "start at login" toggle. Not ported: OS notifications — `DESKTOP.md`'s table has no row for them and legacy never sent one, so they're skipped unless a real need shows up.
- **Shipped (phase 4):** Composio-backed email archive and calendar RSVP, today's meetings in Notes, and FreeAgent invoicing (contacts, draft creation, re-checking for a double-bill just before creating) — all behind the Worker, queued through the outbox when offline.
- **Shipped (phase 5):** a stateless MCP endpoint on the Worker (`get_config`, `get_doc`, `put_doc`, `list_docs`, limited to `days/` and `todos/`) behind the same per-device bearer token as every other route, for the briefing scheduled task to read config and write through. Verified live against the deployed Worker with a real device token. Still open: wiring it up as a custom connector in claude.ai and confirming a real weekday run writes `days/YYYY-MM-DD` — deferred for now.
- **In progress (phase 6, Android):** toolchain installed (Java, Android SDK/NDK, rustup with the Android Rust targets), `apps/desktop/src-tauri/gen/android` scaffolded, desktop-only features (tray, autostart, idle probe, Chrome tab reuse) gated out, and a debug APK builds and installs on a real phone (`cd apps/desktop && ANDROID_HOME=~/Library/Android/sdk NDK_HOME=~/Library/Android/sdk/ndk/<28.x+> JAVA_HOME="$(brew --prefix openjdk@17)" PATH="$(brew --prefix rustup)/bin:$PATH" npx tauri android build --debug`, then `adb install -r` the APK under `src-tauri/gen/android/app/build/outputs/apk/universal/debug/`). Use an NDK version 28 or later — earlier ones don't 16 KB-align native libraries by default, which Android flags and newer devices can refuse to load. Not yet done: confirming it works offline and syncs with the Mac. Known gap: the device-token Keychain backend (`keyring` 3.6, apple-native feature) has no real Android Keystore support yet, so Android currently falls back to an unpersisted mock store — fine for this build smoke test, not for a real install.
- **Deliberately not ported:** the legacy combobox widget (replaced with a plain `<datalist>`: its custom positioning existed only to work around the Mac app's webview, a phase 3 concern already resolved by the real window).
- **Done-when checks:** 150 Vitest tests pass across shared/web/worker/import (26/77/40/7), plus `cargo test` for the Rust Keychain/idle-probe logic; every screen was verified live against the real Worker/D1; sync (push, pull, LWW, tombstones, offline retry) is covered by `packages/shared/test/sync.test.ts`, `packages/web/test/sync.test.ts` and `worker/test/sync.test.ts`; `git grep` finds no personal data in the repo. Phase 3's two live checks are now both verified: a desktop build paired against the real deployed Worker and pulled over `/sync` successfully, and a real lock/unlock session showed the auto-stop and Resume prompt as `DESKTOP.md` describes.

Run the web app against the local Worker:
```
cd packages/web && cp .env.example .env.local   # point VITE_API_BASE at your local or deployed Worker
npm run dev --workspace packages/web
```
Pair it from `/auth/pair-code` + `/auth/device` (see `docs/DATA_MODEL.md`), same as any other device.

## Licence
MIT. See `LICENSE`.
