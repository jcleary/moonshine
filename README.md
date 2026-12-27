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
5. Copy `private/config.local.json` to the repo root and `npm run import:data` to load it (and `data/daily-desk-export-*.json`, if present) into that local database.
6. `cd worker && npx wrangler dev` serves `/health`, `/auth/pair-code`, `/auth/device`, `/sync` against the local database.

Creating the real Cloudflare D1 database (`wrangler d1 create`) and deploying the Worker are separate, deliberate steps — ask before doing either.

## Status (phase 2 complete)
The Worker is deployed to Cloudflare. The web app (`packages/web`) is a Vite + TS port of the legacy single file, sharing one local-first IndexedDB store and sync engine (`src/store/`):

- **Ported:** device pairing, Settings (edit `settings/config` as JSON, manage companies), Today's to-do list and email briefing card (reads `days/{date}`, written once the phase 5 job exists; Done/Undo/move-to-to-do work now), Board (kanban, tags, search, drag-and-drop), the time tracker (start/stop, nudge, Edit times, Review & commit into `worklog`), Hours (stats, calendar, log/edit/delete entries, CSV export), Notes (list, search, autosave, linking to people/companies), People/CRM (people and companies, connections between them, linked meeting notes).
- **Deliberately not ported (later phases):** invoicing itself (FreeAgent — phase 4; Hours shows an honest placeholder), briefing RSVP and "Archive & done" and linking a note to a meeting (all need the phase 4/5 Composio calendar/mail integration), the legacy combobox widget (replaced with a plain `<datalist>`: its custom positioning existed only to work around the Mac app's webview, a phase 3 concern).
- **Done-when checks:** 71 Vitest tests pass across web/worker/import; every ported screen was also verified live in a browser against the real Worker/D1; sync (push, pull, LWW, tombstones, offline retry) is covered by `packages/shared/test/sync.test.ts`, `packages/web/test/sync.test.ts` and `worker/test/sync.test.ts`; `git grep` finds no personal data in the repo.

Run the web app against the local Worker:
```
cd packages/web && cp .env.example .env.local   # point VITE_API_BASE at your local or deployed Worker
npm run dev --workspace packages/web
```
Pair it from `/auth/pair-code` + `/auth/device` (see `docs/DATA_MODEL.md`), same as any other device.

## Licence
MIT. See `LICENSE`.
