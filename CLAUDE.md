# CLAUDE.md – Moonshine

You are rebuilding **Moonshine**, a single-user productivity app (email briefing, to-dos and board, time tracker, hours and invoicing, meeting notes, light CRM), as a native **macOS and Android app with Tauri 2**, backed by **Cloudflare Workers + D1**. This is an **open-source** repository: see "Privacy" below.

The current app is a single HTML file that ran as a claude.ai artifact. It lives in `private/legacy/index.html`, a **gitignored** folder the owner unzips locally. Use it as the reference implementation; never copy personal details out of it.

Read these before writing code:

- `docs/PLAN.md` – the phases, in order, with "done when" checks. Work one phase at a time.
- `docs/SPEC.md` – what every screen does today. This is the acceptance spec.
- `docs/DATA_MODEL.md` – collections, fields, D1 schema and the sync protocol.
- `docs/CONFIG.md` – everything personal is configuration. Read before touching accounts, email or invoicing.
- `docs/INTEGRATIONS.md` – every external call and what replaces it.
- `docs/DESKTOP.md` – the macOS-only features and how to port them to Tauri.
- `docs/BRIEFING_TASK.md` – the scheduled job that writes the morning briefing.
- `private/legacy/` (if present) – the old app and its behaviour tests (`tests/run.js`, 161 checks). Port the behaviours, not the harness.

## Decisions already made (don't revisit without asking)

1. **Shell:** Tauri 2 for macOS (Apple Silicon) and Android. One web front end shared by both.
2. **Back end:** Cloudflare Worker (TypeScript) + D1. Stay inside the Workers **Free** plan: no polling faster than 60 s, no full-table scans on hot paths (D1 bills rows read).
3. **Offline-first for everything.** The app reads and writes a local SQLite database (Tauri SQL plugin). Changes go into a local outbox and sync to D1. Network is only required for things that live elsewhere (briefing generation, email archive, invite replies, Work Log hours, FreeAgent).
4. **Sync:** pull changes since a sequence number every 60 s while the app is visible, immediately on focus / unlock / wake / resume and after local writes; paused in the background. Single user, so **last write wins per document** by `updatedAt`; deletes are tombstones.
5. **Email, calendar, FreeAgent, Zoom: via Composio** (REST API, called only from the Worker with a secret API key). Keep each integration behind a small interface so official Google/Microsoft APIs can replace it later.
6. **Auth:** single user. Per-device bearer tokens issued by the Worker, stored in the OS keychain/keystore. No third-party secrets ever reach the apps.
7. **Licence:** MIT.

## Privacy (open source)

- **No personal data in the repo:** no real names, email addresses, company names, FreeAgent subdomains or ids, rates, or meeting details in code, tests, fixtures, screenshots, commit messages or docs. Use `example.com` and "Client A / Client B".
- Personal values come from config (`settings/config` in the database, first loaded from a gitignored `config.local.json`). Secrets come from `wrangler secret` / `.dev.vars`. See `docs/CONFIG.md`.
- `private/`, `data/*.json`, `config.local.json` and `.dev.vars` are gitignored. Before every commit, check `git status` shows none of them.

## Conventions

- **Language:** TypeScript everywhere except small Rust Tauri commands/plugins.
- **Front end:** Vite + TypeScript. Start by porting the legacy file into modules with minimal behaviour change. Keep the look: DM Sans / Bricolage Grotesque / DM Mono, cream/ink/cobalt/sun palette, pill buttons, 16–20 px card radius.
- **Data access:** keep the legacy `db.doc(path)` / `db.collection(name)` shape (`get`, `set`, `update`, `delete`, `onSnapshot`) as a thin client over the local SQLite store, so ported UI code barely changes.
- **Copy:** plain British English, no em dashes in UI text.
- **Safety:** the app never sends email, never responds to invites without a click, never sends invoices (drafts only), and asks before deleting anything (two-step confirm).
- **Tests:** Vitest for logic (sync, LWW merge, week grouping, invoice lines, meeting matching, timer heal); Testing Library for UI; Miniflare/wrangler for the Worker. Fictional fixtures only.

## Versions and releases

- A version bump happens once per round of work, not once per change. The first time you rebuild the app after the last release, bump the patch version in `apps/desktop/src-tauri/tauri.conf.json` (and the Android project, once that's built again); every further local rebuild/reinstall while the owner is still testing that round keeps the same number.
- Only cut a GitHub Release when the owner asks for one ("do a release", "ship it", etc.) — that request is itself the go-ahead to publish, no separate confirmation needed. Then: write a changelog from the commits since the last release tag, build the artifacts being released (the macOS app; the Android APK only if the owner also asked for a fresh one), `git tag vX.Y.Z` and push it, and `gh release create` with that changelog and the built artifacts attached.
- Don't cut a release off the back of an ordinary "commit and push" or a version bump alone — those are separate asks.

## Repo layout (target)

```
apps/desktop/        Tauri 2 app (src-tauri/ + web front end)
packages/web/        shared Vite + TS front end
packages/shared/     types, config schema, sync engine, merge rules
worker/              Cloudflare Worker (API, sync, integrations, MCP endpoint), migrations/
scripts/import/      import of data/daily-desk-export-*.json and config.local.json into D1
docs/                plan and specs
private/             (gitignored) legacy app and tests, owner's notes
data/                (gitignored *.json) data export
```

## Working agreement

- Before each phase, restate its "done when" list from `docs/PLAN.md` and check it at the end.
- The legacy app keeps running until the new app passes the phase 7 checks; the owner switches over.
- When the spec is ambiguous, check `private/legacy/index.html` if present, then ask.
