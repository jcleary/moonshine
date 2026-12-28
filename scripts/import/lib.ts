// Pure mapping from the legacy export / config files to {collection, id, data, updatedAt}
// rows ready to write into the `docs` table. Kept free of file and D1 I/O so it's easy to
// test with fictional fixtures (CLAUDE.md "Tests ... Fictional fixtures only").
import type { Config } from "@moonshine/shared";

export interface ImportDoc {
  collection: string;
  id: string;
  data: unknown;
  updatedAt: number;
}

export interface ExportFile {
  app: string;
  exportedAt: string;
  collections: Record<string, Array<Record<string, unknown>>>;
}

/** Work Log is rolled into this app's own database: see docs/PLAN.md decision 1. */
export interface WorkLogExport {
  companies: Array<{ id: string | number; name: string; hourly_rate?: number | null }>;
  entries: Array<{
    id?: string | number;
    company_id: string | number;
    company?: string;
    date: string;
    start?: string | null;
    end?: string | null;
    hours: number;
    notes?: string | null;
    hourly_rate?: number | null;
  }>;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** Best-effort `updatedAt` for a legacy doc that may not carry one explicitly. */
function docUpdatedAt(doc: Record<string, unknown>, fallback: number): number {
  return (
    asNumber(doc.updatedAt) ??
    asNumber(doc.doneAt) ??
    asNumber(doc.loggedAt) ??
    asNumber(doc.lastBeat) ??
    asNumber(doc.createdAt) ??
    fallback
  );
}

export function buildDocsFromExport(exportFile: ExportFile): ImportDoc[] {
  const fallback = Date.parse(exportFile.exportedAt) || Date.now();
  const docs: ImportDoc[] = [];
  for (const [collection, items] of Object.entries(exportFile.collections)) {
    for (const item of items) {
      const { id, ...data } = item;
      if (typeof id !== "string") throw new Error(`${collection}: doc without a string id`);
      docs.push({ collection, id, data, updatedAt: docUpdatedAt(item, fallback) });
    }
  }
  return docs;
}

export function buildConfigDoc(config: Config, importedAt: number): ImportDoc {
  return { collection: "settings", id: "config", data: config, updatedAt: importedAt };
}

/** Companies and their logged hours, moved from the external Work Log connector into D1. Companies become crm/{id} company docs (DATA_MODEL.md), onTimer defaulted on since they came from Work Log. */
export function buildWorkLogDocs(workLog: WorkLogExport, importedAt: number): ImportDoc[] {
  const docs: ImportDoc[] = [];
  for (const company of workLog.companies) {
    docs.push({
      collection: "crm",
      id: String(company.id),
      data: { type: "company", name: company.name, hourlyRate: company.hourly_rate ?? null, onTimer: true, createdAt: importedAt, updatedAt: importedAt },
      updatedAt: importedAt,
    });
  }
  for (const entry of workLog.entries) {
    const id = entry.id != null ? String(entry.id) : `${entry.company_id}-${entry.date}-${docs.length}`;
    docs.push({
      collection: "worklog",
      id,
      data: {
        companyId: String(entry.company_id),
        company: entry.company ?? "",
        date: entry.date,
        start: entry.start ?? null,
        end: entry.end ?? null,
        hours: entry.hours,
        notes: entry.notes ?? "",
        hourlyRate: entry.hourly_rate ?? null,
      },
      updatedAt: importedAt,
    });
  }
  return docs;
}
