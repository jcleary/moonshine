# Data model and sync

The legacy app stores JSON documents in collections (`collection/id`), Firestore-style. Keep that model: it makes the port and the import trivial, and a single-user app doesn't need relational tables. Add indexed generated columns where a query needs them.

## Collections (as exported)

`fromItem` keys and ids are strings. Times are epoch milliseconds unless noted.

### `days/{YYYY-MM-DD}`: one email briefing per weekday
```
{ date: "2026-12-18", covers: "Thu 17 – Fri 18 Dec", generatedAt: "<ISO UTC>",
  items: [{
    id, title, detail, more?,                 // more = long text behind "Show more"
    tag: "Ops"|"Reply"|"Decide"|"Schedule"|"Check"|"FYI"|"Low"|"Hours",
    source: "<account key>",                 // account key from config accounts[] (legacy data uses the same keys)
    threadIds?: [..], messageIds?: [..],       // Gmail thread ids (gmail accounts) / Outlook message ids
    url, status: ""|"done"|"archived"|"moved", closedAt?,
    invite?: { cal: "<account key>", calendarId?, eventId, when, clash, response? }
  }] }
```
Item status changes are written by the app (Done, Archive & done, → To-do, Undo, invite responses). The briefing job creates the document; the app only updates items.

### `todos/{id}`: every to-do (also the Board cards)
```
{ text, done, createdAt, doneAt?, updatedAt?,
  note?: "from briefing"|"", fromItem?: "<dayId>/<itemId>",
  src?: { source, threadIds, messageIds, url },   // email behind a moved briefing item ("Archive email")
  archived?, meeting?: "<meeting name>, <Ddd d Mon>",
  col?: "backlog"|"notstarted"|"inprogress"|"waiting",   // never "done"; Done = done:true
  onList?: bool,       // missing = shown on the Today list
  tags?: [tag ids], order?: number }
```

### `sessions/{id}`: time tracker sessions
```
{ company, companyId, date: "YYYY-MM-DD", start, end: null|ms, lastBeat, note,
  logged, loggedAt?, loggedHours?, stopReason: ""|"sleep"|"lock"|"idle"|"closed", device }
```
At most one open session (`end: null`). Ids are made on the device.

### `notes/{id}`: meeting notes
```
{ title, body, createdAt, updatedAt,
  meeting: null | { title, start, end, cal: "<account label>" },
  people: [crm ids] }
```

### `crm/{id}`: people and companies
```
person:  { type: "person", name, role?, email?, phone?, location?, linkedin?, about?, isTag?: bool, createdAt, updatedAt }
company: { type: "company", name, website?, location?, about?, hourlyRate?: number|null, onTimer?: bool, isTag?: bool, createdAt, updatedAt }
```
`onTimer` (missing = not shown) controls whether the company appears as a client in the time tracker and Hours — one company record, not a separate list. `hourlyRate` feeds the timer's "Commit timer hours" default and FreeAgent invoicing. `isTag` (missing = not shown) controls whether the record also appears as a Board tag — see `tags/{name}` below.

### `crmlinks/{id}`: connections, read as "a <label> b"
```
{ a: crmId, b: crmId, label: "works for", note?, createdAt, updatedAt? }
```
When a person meets a company, the person is `a`.

### `invoices/{freeagentInvoiceId}`: drafts created from the app (a local record; FreeAgent stays the source of truth)
```
{ companyId, company, contact, reference, url, weeks: ["YYYY-MM-DD" Mondays], createdAt }
```

### `worklog/{id}`: Work Log, rolled into this app's own database
Work Log was a separate custom MCP connector (`list_companies`, `log_time`, `query_hours`, `update_entry`, `delete_entry`, `export_csv`, `set_hourly_rate`). Decision (PLAN.md, open decision 1): move it into D1 and retire the connector, so the Hours tab works offline like everything else — no Worker integration endpoint, just sync. Companies are the `crm/{id}` company docs above (not a separate `companies` collection); `companyId` on a `worklog`/`sessions`/`invoices` doc is a `crm` id.
```
worklog/{id}: { companyId, company, date: "YYYY-MM-DD", start, end, hours, notes, hourlyRate: number|null }
```
`config.freeagent.clients[].workLogCompanyId` matches against this same `companyId` (the name is historical; it's the crm company's id). "Commit timer hours" (one entry per company per day, rounded to 5 min) writes a `worklog/{id}` doc instead of calling `log_time`.

### `settings/*`
- `settings/config` (new): the personal configuration from `config.example.json` (accounts, owner, FreeAgent, invoice defaults). Synced like any other doc; never in the repo. See CONFIG.md.
- ~~`settings/tags`~~: replaced by `tags/{name}` docs below.
- ~~`settings/companies`~~: replaced by `crm/{id}` company docs above.

### `tags/{name}`: the Board tag list
```
{ name, crmRef?: "<crm id>", order: number, createdAt, updatedAt? }
```
A tag's id is the name it was created with (so it sorts and links the same way `settings/*` docs do), and stays stable even after a rename — `name` is what's displayed, `id` is what `todos/{id}.tags` references. `crmRef` is set when the tag mirrors a CRM company or person (`crm/{id}.isTag: true`; toggling that checkbox creates or removes the linked tag doc, blocked while any to-do still carries it). A to-do made from a briefing item ("→ To-do") is auto-tagged with any CRM-linked tag whose name appears in the item's title or detail.

### Device-only state (localStorage today, local SQLite or preferences in Tauri; not synced)
`dd-device` (device id), `dd-pending-sessions` (unsynced timer writes; replaced by the outbox), `dd-sessions-cache`, `dd-note-<id>` (unsynced note copy; replaced by the outbox), `dd-board-filter`, `dd-board-col`, `dd-crm-kind`, `dd-inv-client`, `dd-mail-tab` (Chrome tab id for "open ↗").

## D1 schema (proposal)

```sql
CREATE TABLE docs (
  collection TEXT NOT NULL,
  id         TEXT NOT NULL,
  data       TEXT NOT NULL,            -- JSON
  updated_at INTEGER NOT NULL,         -- ms, from the client (LWW key)
  deleted    INTEGER NOT NULL DEFAULT 0,
  seq        INTEGER NOT NULL,         -- server change sequence
  PRIMARY KEY (collection, id)
);
CREATE INDEX docs_seq ON docs(seq);
-- examples of generated columns if a server-side query needs them:
-- ALTER TABLE docs ADD COLUMN s_date TEXT GENERATED ALWAYS AS (json_extract(data,'$.date')) VIRTUAL;
CREATE TABLE meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL);   -- k='seq'
CREATE TABLE devices (id TEXT PRIMARY KEY, name TEXT, token_hash TEXT NOT NULL, created_at INTEGER, last_seen INTEGER);
CREATE TABLE pairing_codes (code TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);   -- one-time, 10 min TTL
```

## Auth

Per-device bearer tokens (docs/CONFIG.md "Auth"), issued in two steps so no secret but `ADMIN_SECRET` ever leaves the Worker:
- `POST /auth/pair-code` with `Authorization: Bearer <ADMIN_SECRET>` → `{ code, expiresAt }` (10 min).
- `POST /auth/device` with `{ code, name }` → `{ deviceId, token }`; the code is deleted on use (one-time). Store only `sha256(token)` in `devices`.
- Every other endpoint requires `Authorization: Bearer <token>`.

## Sync protocol

**Pull:** `GET /sync?since=<seq>&limit=500` → `{ docs: [{collection,id,data,updated_at,deleted,seq}], seq: <max>, more: bool }`
- `SELECT … FROM docs WHERE seq > ? ORDER BY seq LIMIT ?`: index-only, so an empty pull costs ~1 row read.

**Push:** `POST /sync` with `{ ops: [{collection,id,data,updated_at,deleted}] }` (batched, up to ~100)
- For each op: a single `INSERT … ON CONFLICT (collection, id) DO UPDATE … WHERE excluded.updated_at >= docs.updated_at` — the row-level `WHERE` guard is the last-write-wins check and the write in one atomic statement; `meta.changes` says whether it applied.
- Returns accepted ops and the new `seq`; rejected (older) ops return the winning row so the client overwrites its copy.

**Client:**
- Local tables mirror `docs`, plus `outbox(op_id, collection, id, data, updated_at, deleted, tries, last_error)` and `sync_state(last_seq)`.
- Every write goes to the local table **and** the outbox in one transaction; the UI updates at once.
- The sync loop flushes the outbox (with backoff on failure), then pulls. It runs every 60 s while visible, on focus/unlock/wake/resume, and 1 s after a local write.
- Merge rule on pull: apply a server doc unless the local copy has a pending outbox op with a newer `updated_at`.
- Deletes are tombstones (`deleted=1`, data kept minimal). Optionally purge tombstones older than 90 days.

**Invariants to keep from the legacy app** (see SPEC.md):
- Timer: at most one open session; duplicate opens merge into the earliest of the same company; an older open one for another company ends when the newer started.
- Repeat Start/Stop clicks within 1 s are ignored.
- Notes and timer edits are never lost while offline.
