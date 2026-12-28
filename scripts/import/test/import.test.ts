import { afterEach, describe, expect, it } from "vitest";
import { buildConfigDoc, buildDocsFromExport, buildWorkLogDocs, type ExportFile, type WorkLogExport } from "../lib.js";
import { parseConfig } from "@moonshine/shared";

describe("buildDocsFromExport", () => {
  it("flattens every collection, keeping the id and dropping it from data", () => {
    const exportFile: ExportFile = {
      app: "Daily Desk",
      exportedAt: "2026-01-05T07:00:00.000Z",
      collections: {
        todos: [{ id: "t1", text: "Reply to Client A", done: false, updatedAt: 1700000000000 }],
        notes: [{ id: "n1", title: "Planning", body: "", createdAt: 1600000000000 }],
      },
    };
    const docs = buildDocsFromExport(exportFile);
    expect(docs).toHaveLength(2);
    expect(docs[0]).toEqual({
      collection: "todos",
      id: "t1",
      data: { text: "Reply to Client A", done: false, updatedAt: 1700000000000 },
      updatedAt: 1700000000000,
    });
    expect(docs[1].updatedAt).toBe(1600000000000); // falls back to createdAt
  });

  it("falls back to exportedAt when a doc has no timestamp field", () => {
    const exportFile: ExportFile = {
      app: "Daily Desk",
      exportedAt: "2026-01-05T07:00:00.000Z",
      collections: { settings: [{ id: "tags", list: ["Client A"] }] },
    };
    const [doc] = buildDocsFromExport(exportFile);
    expect(doc.updatedAt).toBe(Date.parse("2026-01-05T07:00:00.000Z"));
  });

  it("rejects a doc without a string id", () => {
    const exportFile: ExportFile = {
      app: "Daily Desk",
      exportedAt: "2026-01-05T07:00:00.000Z",
      collections: { todos: [{ text: "oops" }] },
    };
    expect(() => buildDocsFromExport(exportFile)).toThrow();
  });
});

describe("buildConfigDoc", () => {
  it("writes settings/config from the validated config", () => {
    const config = parseConfig({ owner: { name: "Alex Example" } });
    const doc = buildConfigDoc(config, 123);
    expect(doc).toEqual({ collection: "settings", id: "config", data: config, updatedAt: 123 });
  });
});

describe("buildWorkLogDocs", () => {
  it("moves Work Log companies into crm/ company docs (onTimer on) and entries into worklog/ docs", () => {
    const workLog: WorkLogExport = {
      companies: [{ id: 1, name: "Client A", hourly_rate: 75 }],
      entries: [
        {
          id: 501,
          company_id: 1,
          company: "Client A",
          date: "2026-01-05",
          start: "09:00",
          end: "17:00",
          hours: 8,
          notes: "Sprint planning",
          hourly_rate: 75,
        },
      ],
    };
    const docs = buildWorkLogDocs(workLog, 999);
    expect(docs).toEqual([
      {
        collection: "crm",
        id: "1",
        data: { type: "company", name: "Client A", hourlyRate: 75, onTimer: true, createdAt: 999, updatedAt: 999 },
        updatedAt: 999,
      },
      {
        collection: "worklog",
        id: "501",
        data: {
          companyId: "1",
          company: "Client A",
          date: "2026-01-05",
          start: "09:00",
          end: "17:00",
          hours: 8,
          notes: "Sprint planning",
          hourlyRate: 75,
        },
        updatedAt: 999,
      },
    ]);
  });

  it("makes up a stable id for an entry with none", () => {
    const docs = buildWorkLogDocs({ companies: [], entries: [{ company_id: 2, date: "2026-01-06", hours: 1 }] }, 1);
    expect(docs[0].id).toBe("2-2026-01-06-0");
  });
});

describe("local D1 round trip", () => {
  let dispose: (() => Promise<void>) | undefined;

  afterEach(async () => {
    await dispose?.();
    dispose = undefined;
  });

  it("every imported doc reads back with the same collection, id and data", async () => {
    const { getPlatformProxy } = await import("wrangler");
    const { mkdtemp } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const path = await import("node:path");
    const persistDir = await mkdtemp(path.join(tmpdir(), "moonshine-import-test-"));

    const { env, dispose: disposeProxy } = await getPlatformProxy<{ DB: D1Database }>({
      configPath: path.join(import.meta.dirname, "../../../worker/wrangler.toml"),
      persist: { path: persistDir },
    });
    dispose = disposeProxy;

    // getPlatformProxy gives a blank D1 database; apply the schema by hand
    // (the Worker's own tests apply it through wrangler's migration runner).
    const { readFile } = await import("node:fs/promises");
    const migrationSql = await readFile(
      path.join(import.meta.dirname, "../../../worker/migrations/0001_init.sql"),
      "utf8",
    );
    // D1's exec() splits on newlines, so collapse each statement onto one line
    // before running it (it doesn't support running a whole .sql file as-is).
    const statements = migrationSql
      .split("\n")
      .map((line) => line.replace(/--.*$/, ""))
      .join(" ")
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const statement of statements) {
      await env.DB.prepare(statement).run();
    }

    const exportFile: ExportFile = {
      app: "Daily Desk",
      exportedAt: "2026-01-05T07:00:00.000Z",
      collections: {
        todos: [{ id: "t1", text: "Reply to Client A", updatedAt: 1700000000000 }],
        notes: [{ id: "n1", title: "Planning", createdAt: 1600000000000 }],
      },
    };
    const docs = buildDocsFromExport(exportFile);

    for (const doc of docs) {
      await env.DB.prepare("INSERT INTO docs (collection, id, data, updated_at, deleted, seq) VALUES (?, ?, ?, ?, 0, ?)")
        .bind(doc.collection, doc.id, JSON.stringify(doc.data), doc.updatedAt, 1)
        .run();
    }

    const { results } = await env.DB.prepare("SELECT collection, id, data FROM docs ORDER BY id").all<{
      collection: string;
      id: string;
      data: string;
    }>();
    expect(results).toHaveLength(docs.length);
    for (const row of results) {
      const expected = docs.find((d) => d.id === row.id)!;
      expect(row.collection).toBe(expected.collection);
      expect(JSON.parse(row.data)).toEqual(expected.data);
    }
  });
});
