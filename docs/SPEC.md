# Moonshine – feature spec (as built, 27 Dec 2026)

Reference implementation: `legacy/index.html`. Tabs: **Today**, **Board**, **Hours**, **Notes**, **People**, plus an **Edit times** page (`#times`). Works on a phone-sized screen too.

## Today

### 1. Email briefing (top)
- One briefing per weekday (Mon covers the weekend), written by the scheduled job into `days/YYYY-MM-DD`. Previous / Next move between days; the previous day shows its open count.
- Items are sorted by tag order: Ops, Reply, Decide, Schedule, Check, FYI, Low. Each shows title, detail, source, tag; "Show more/less" when it has `more`.
- Actions: **Done**, **Archive & done** (archives the email(s) in the right account), **→ To-do** (adds a to-do "from briefing" that keeps an "Archive email" link). Closed items are hidden; "Show completed" reveals them with **Undo**.
- **Invites:** Accept / Maybe / Decline / Done; the item shows the time and any clash across all configured calendars. After replying, the email is archived if possible.
- **Unlogged hours** from a previous day appear first as "Log <day>'s hours" and open the review.
- "open ↗" opens the email (on the Mac, reusing one Chrome tab).

### 2. To-do (middle)
- Shows to-dos with `onList` not false. Checkbox ticks (moves the Board card to Done); click the text to edit (Enter saves, Escape cancels). Labels: tags, "from <day>", "from briefing", "from <meeting>"; "Archive email" for moved briefing items.
- **Hide** (on hover on the Mac, always on the phone) sets `onList:false` with an Undo toast; the card stays on the Board.
- "Show completed (n)" toggle; "Board →" link. Add box at the bottom.
- Phone: text on its own line, everything else on a small line below.

### 3. Time tracker (bottom)
- Pick a client (Work Log company) and **Start**. One timer at a time; Start closes any open one. Repeat clicks within 1 s are ignored.
- Stops automatically on sleep, lock, or 10 min idle (Mac only), and when the app was closed while running; then offers **Resume / Keep stopped**.
- Nudge buttons +5m / +15m / −5m / −15m move the running start.
- Offline-safe: changes show at once, are kept on the device, retry until saved; a "not synced yet" note appears after a few seconds.
- Menu bar shows the running timer (Mac).
- **Review & commit**: one Work Log entry per company per day, rounded to 5 min, after review. Edit times page: change/add/delete sessions per day.
- Mac: on unlock with no timer running, the app comes to the front and prompts to start the clock.
- Footer: **Export all data (JSON)**.

## Board
- Kanban of every to-do: Backlog, Not started, In progress, Waiting, Done. Column = Done if ticked, else `col` (Backlog if missing). Unticking returns a card to its previous column.
- Drag between and within columns (desktop); each card has a column menu ("Moved to …" toast on the phone). Click the text to edit. Switch "To-do list" = `onList`.
- Tags: chips on cards, "+ Tag" menu, filter chips (All, each tag, Untagged), "+ New tag". A card added while filtered gets that tag. Some tags are plain free text; others mirror a CRM company or person ("Show as a tag on the Board" on its record, People tab) and keep showing that record's current name even after a rename. A to-do made from a briefing item ("→ To-do") is auto-tagged with any CRM-linked tag whose name appears in the item's text.
- Search: card text, tags, meeting, note; all words must match; highlights; includes older Done cards. "/" or Cmd+F focuses, Esc clears.
- Done shows 14 days; "Show older done".
- Columns fill the window and scroll independently. Phone: one column at a time with a tab bar (counts) and left/right swipe.

## Hours
- Work Log ledger: month and company filters, Export CSV; stats (month total with £, last logged, all time); calendar (green logged, red weekday with nothing, cream weekend; week totals hours and £); click a day to filter entries and set the form date.
- Log time form: company, date, duration presets or Other, start (today defaults to ending now; other days 09:00), end follows. Entries: edit in place, delete with confirm.
- **Invoices** (below Entries): only the title and **Load weeks to invoice** until clicked. Then pick the client, tick un-invoiced weeks (after the latest invoiced week; earlier gaps behind a toggle; current week marked in progress), see the summary, **Create draft invoice** in FreeAgent. Recent invoices listed with links; Refresh from FreeAgent. Rules in INTEGRATIONS.md.

## Notes
- Apple Notes-like: list (Today / Previous 7 days / Earlier, search) and editor (title, body). Autosave as you type; kept on the device when offline and synced later.
- **+ New note** takes the name of the meeting happening now or starting within 10 minutes (all configured calendars; the most recently started wins) unless a title was typed. A **Meeting** menu lists today's meetings; picking one renames the note if it's untitled or still named after the previous meeting.
- **People** row: link people/companies via the picker (Enter on a new name creates a person). Chips open the person.
- Delete with two-step confirm.

## People (light CRM)
- People (name, job title, email, phone, location, LinkedIn, notes) and companies (name, website, location, hourly rate, a "Shown on the Time Tracker" checkbox, notes). Both also have a "Show as a tag on the Board" checkbox, which creates or removes the matching Board tag (blocked while any to-do still carries it); renaming a tagged record updates the tag's label everywhere. Autosave. Search and filter All / People / Companies. A company is the single record for both the CRM and the time tracker/Hours — no separate company list in Settings.
- **Connections:** picker for an existing record or "New company/person '…'"; relationship (suggestions: works for, founder of, director of, advisor to, client of, reports to, colleague of, introduced by, investor in, partner of, plus used labels); note. Shown as a sentence "Alex Example **works for** Example Corp" on both records; Edit, Remove (confirm). A person is always the subject when linked to a company.
- **Meeting notes** linked to the record, with "+ New note" pre-linked.
- Delete removes the record's connections and unlinks it from notes.

## Cross-cutting
- Design: the existing design system (cream background, ink text, cobalt links, sun highlights, DM Sans / Bricolage Grotesque / DM Mono, pill buttons, cards with 16–20 px radius).
- Picker component (not `<datalist>`, which the Mac webview showed unreliably): keyboard (arrows, Enter, Esc), follows scrolling, flips above when near the bottom.
- Two-step confirm for every delete. Toasts with optional Undo.
- Escape all third-party text; link only to https URLs.
