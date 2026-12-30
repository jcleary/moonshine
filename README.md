# Moonshine

**A no-nonsense productivity app for fractional CTOs — and any other fractional CXO — juggling several clients at once.**

One morning briefing across every inbox and calendar you run, a kanban board, a time tracker that knows when you've stepped away, hours and invoicing, meeting notes, and a light CRM. Native on macOS and Android, synced through your own private Cloudflare backend, working offline by default.

![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue) ![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Android-lightgrey) ![Built with](https://img.shields.io/badge/built%20with-Tauri%202%20%2B%20Cloudflare-orange)

## Screenshots

📸 Coming soon — the app is still mid-rebuild (see **Status** below), and screenshots will go here once there's a demo build with fake data rather than a real client's inbox in the frame.

## Why this exists

Most "productivity" tools are built for teams. If you're a fractional CTO (or CFO, COO, CPO — any CXO working across several companies at once), you don't need a shared workspace, you need **one place that already knows which client an email, a to-do or an hour belongs to**, without tagging it by hand every time.

Moonshine is that: a single-user app, built around how one person actually spends a week split across several companies — not a cut-down version of a team tool.

## Features

### 🌅 Morning briefing
One briefing a day, pulled from every inbox and calendar you've connected, sorted by urgency (Reply, Decide, Schedule, Check, FYI...). Turn an item into a to-do, archive the email, or respond to a meeting invite — with clash detection against your other calendars — without leaving the app.

### 📋 Board & to-dos
A kanban board (Backlog → Not started → In progress → Waiting → Done) shared with a simple Today list. Drag and drop, tag filtering, full-text search. Tags can be plain labels or linked straight to a company or person in your CRM, so renaming a client relabels every card instantly, and a briefing item that mentions a client by name gets tagged automatically the moment you turn it into a to-do.

### ⏱️ Time tracker
Pick a client, hit start. One timer at a time, nudge buttons to adjust it, and it stops itself when you lock your screen, your laptop sleeps, or you've gone idle too long — with a Resume prompt when you're back, so you're never left running the clock by accident.

### 💷 Hours & invoicing
A proper ledger: monthly totals, a calendar heatmap of logged vs. missed days, CSV export, and draft invoices created directly in FreeAgent — never sent automatically, always a draft you review first.

### 📝 Meeting notes
New notes are named after whatever's on your calendar right now, and link back to the people and companies they're about.

### 👥 Light CRM
People and companies, with the relationships between them ("works for", "founder of", "advisor to"...), each company doubling as a line in your time tracker and invoicing. Deleting a company is blocked while it still has hours, sessions or invoices attached to it — no silently orphaning your own billing history.

## Opinionated by design

This isn't trying to be configurable for everyone:

- **Single-user, on purpose.** No teams, no sharing, no permissions model to maintain.
- **Offline-first.** Every screen reads and writes a local database first; sync is a background detail, not something you wait on.
- **Last write wins.** One person, one source of truth per record — no merge conflicts to resolve.
- **Native, not a wrapped browser tab.** Tauri instead of Electron: one shared web front end, a real macOS menu bar and tray icon, a real Android app.
- **Integrations through Composio**, not a pile of hand-rolled OAuth flows per provider.
- **Safety rails that can't be configured away:** it never sends an email, never auto-responds to an invite, invoices are always drafts, and every delete needs a second confirmation.

If none of that suits how you work, the honest answer isn't a settings toggle — it's forking it.

## Feature requests, or just fork it

Open an issue if there's something you think belongs here — genuinely happy to hear it. But given how opinionated this is, the faster path for anything that doesn't fit the shape above is: fork it and rebuild the bits you need. It's MIT-licensed specifically so you can.

## What it costs to run

- **Hosting:** a Cloudflare Worker + D1 database. For one person's data, this sits comfortably inside Cloudflare's free tier — realistically free, or a few cents a month at worst.
- **Composio:** needed for Gmail/Google Workspace, Microsoft 365, calendars, FreeAgent and Zoom — check their current plan against how many accounts you connect.
- **An AI subscription (e.g. Claude):** the morning briefing is written by a scheduled AI task that reads your inboxes and calendars through Composio — you'll need an assistant capable of running a scheduled task to generate it. Everything else in the app works without one.

## Getting started (self-hosting)

1. Clone this repo.
2. Install Node 22+, Rust (via rustup), Xcode (macOS), Android Studio (Android), and `npm i -g wrangler`; run `wrangler login`.
3. `npm install` at the repo root (npm workspaces: `packages/shared`, `packages/web`, `worker`, `scripts/import`).
4. Copy `worker/.dev.vars.example` to `worker/.dev.vars` and set your own `ADMIN_SECRET`.
5. `cd worker && npx wrangler d1 migrations apply moonshine --local` — sets up a local D1 schema, no Cloudflare account needed yet.
6. Fill in your own config from `config.example.json`, then `npm run import:data` to load it locally.
7. `cd worker && npx wrangler dev` serves the API locally; `cd packages/web && npm run dev` runs the web front end against it.

Creating a real Cloudflare D1 database and deploying the Worker are separate, deliberate steps once you're ready to go live.

## Docs
- `docs/PLAN.md` — the rebuild plan, decisions and phases.
- `docs/SPEC.md` — what every screen does.
- `docs/DATA_MODEL.md` — collections, D1 schema, sync protocol.
- `docs/CONFIG.md` — personal configuration and secrets.
- `docs/INTEGRATIONS.md` — the Composio and FreeAgent calls.
- `docs/DESKTOP.md` — the macOS-only features and their Tauri port.
- `docs/BRIEFING_TASK.md` — the scheduled job behind the morning briefing.

## Status

Being rebuilt in the open from a working single-file prototype. Phases 0–5 (web app, desktop shell, Composio integrations, briefing MCP endpoint) are done and running against the real deployed Worker; phase 6 (Android) is in progress — a debug build runs on a real phone, offline sync with the Mac still being verified. See `docs/PLAN.md` for the detailed phase log.

## Licence
MIT. See `LICENSE`.
