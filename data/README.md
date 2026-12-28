# Data

Put the export from the current app here: Today tab → **Export all data (JSON)** (bottom of the page) → `daily-desk-export-YYYY-MM-DD.json`.

Format:
```
{ "app": "Daily Desk", "exportedAt": "<ISO>", "counts": { ... },
  "collections": { "days": [{ "id": "...", ...fields }], "todos": [...], "sessions": [...],
                   "notes": [...], "crm": [...], "crmlinks": [...], "invoices": [...], "settings": [...] } }
```
Each document keeps its original `id`. Field meanings are in `docs/DATA_MODEL.md`.

Optionally, `data/worklog-export.json` — Work Log is rolled into this app's own database (docs/PLAN.md decision 1), so a one-off export from the old Work Log connector can be imported alongside. Companies import as `crm/{id}` company docs with `onTimer` on (DATA_MODEL.md):
```
{ "companies": [{ "id": 1, "name": "Client A", "hourly_rate": 75 }],
  "entries": [{ "id": 501, "company_id": 1, "company": "Client A", "date": "2026-01-05", "start": "09:00", "end": "17:00", "hours": 8, "notes": "", "hourly_rate": 75 }] }
```

This folder holds personal data: keep `data/*.json` in `.gitignore`.
