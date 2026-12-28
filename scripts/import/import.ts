// Imports config.local.json and the data/ export into D1: the local database
// used by `wrangler dev` by default (docs/PLAN.md phase 0 "done when"), or
// the real deployed database with --remote (same docs, via a generated SQL
// file and `wrangler d1 execute --remote`, since D1 has no remote binding
// for scripts to write through directly).
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { getPlatformProxy } from "wrangler";
import { parseConfig } from "@moonshine/shared";
import { buildConfigDoc, buildDocsFromExport, buildWorkLogDocs, type ExportFile, type ImportDoc, type WorkLogExport } from "./lib.js";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const remote = process.argv.includes("--remote");

async function readJson<T>(filePath: string): Promise<T> {
  return JSON.parse(await readFile(filePath, "utf8")) as T;
}

async function latestExportFile(dataDir: string): Promise<string | null> {
  const files = (await readdir(dataDir).catch(() => [])).filter((f) => /^daily-desk-export-.*\.json$/.test(f));
  files.sort();
  return files.length ? path.join(dataDir, files[files.length - 1]) : null;
}

async function main() {
  const configPath = path.join(repoRoot, "config.local.json");
  const config = parseConfig(await readJson(configPath));

  const docs: ImportDoc[] = [];
  const importedAt = Date.now();
  docs.push(buildConfigDoc(config, importedAt));

  const dataDir = path.join(repoRoot, "data");
  const exportPath = await latestExportFile(dataDir);
  if (exportPath) {
    const exportFile = await readJson<ExportFile>(exportPath);
    docs.push(...buildDocsFromExport(exportFile));
    console.log(`Loaded ${path.basename(exportPath)}`);
  } else {
    console.log("No data/daily-desk-export-*.json found; importing config only.");
  }

  const workLogPath = path.join(dataDir, "worklog-export.json");
  const workLogExport = await readJson<WorkLogExport>(workLogPath).catch(() => null);
  if (workLogExport) {
    docs.push(...buildWorkLogDocs(workLogExport, importedAt));
    console.log(`Loaded ${path.basename(workLogPath)} (Work Log rolled into the app's own database)`);
  }

  if (remote) {
    await importDocsRemote(docs);
    return;
  }

  const { env, dispose } = await getPlatformProxy<{ DB: D1Database }>({
    configPath: path.join(repoRoot, "worker", "wrangler.toml"),
    // Match wrangler's own default so this writes into the same local
    // database `wrangler dev` and `wrangler d1 migrations apply --local` use
    // (its default persist path is relative to the process cwd, not the config).
    persist: { path: path.join(repoRoot, "worker", ".wrangler", "state", "v3") },
  });
  try {
    await importDocs(env.DB, docs);
  } finally {
    await dispose();
  }
}

async function importDocs(db: D1Database, docs: ImportDoc[]) {
  const seqRow = await db.prepare("SELECT v FROM meta WHERE k = 'seq'").first<{ v: number }>();
  let seq = seqRow?.v ?? 0;

  const counts: Record<string, number> = {};
  const batchSize = 200;
  for (let i = 0; i < docs.length; i += batchSize) {
    const chunk = docs.slice(i, i + batchSize);
    const statements = chunk.map((doc) => {
      seq += 1;
      counts[doc.collection] = (counts[doc.collection] ?? 0) + 1;
      return db
        .prepare(
          `INSERT INTO docs (collection, id, data, updated_at, deleted, seq) VALUES (?, ?, ?, ?, 0, ?)
           ON CONFLICT (collection, id) DO UPDATE SET
             data = excluded.data, updated_at = excluded.updated_at, deleted = 0, seq = excluded.seq`,
        )
        .bind(doc.collection, doc.id, JSON.stringify(doc.data), doc.updatedAt, seq);
    });
    await db.batch(statements);
  }
  await db.prepare("UPDATE meta SET v = ? WHERE k = 'seq'").bind(seq).run();

  console.log(`Imported ${docs.length} docs:`);
  for (const [collection, count] of Object.entries(counts).sort()) {
    console.log(`  ${collection}: ${count}`);
  }
}

/** Single-quoted SQL string literal, for values going into a generated .sql file (not a bound parameter). */
function sqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function wranglerD1(args: string[]): string {
  return execFileSync("npx", ["wrangler", "d1", ...args], { cwd: path.join(repoRoot, "worker"), encoding: "utf8" });
}

/** Same upsert as importDocs, but against the real deployed database: D1 has no remote binding, so this
 * generates one .sql file and runs it through `wrangler d1 execute --remote --file` (its atomic-import path). */
async function importDocsRemote(docs: ImportDoc[]) {
  const seqResult = JSON.parse(wranglerD1(["execute", "moonshine", "--remote", "--json", "--command", "SELECT v FROM meta WHERE k = 'seq'"])) as [
    { results: { v: number }[] },
  ];
  let seq = seqResult[0]?.results[0]?.v ?? 0;

  const counts: Record<string, number> = {};
  const lines: string[] = [];
  for (const doc of docs) {
    seq += 1;
    counts[doc.collection] = (counts[doc.collection] ?? 0) + 1;
    lines.push(
      `INSERT INTO docs (collection, id, data, updated_at, deleted, seq) VALUES (${sqlString(doc.collection)}, ${sqlString(doc.id)}, ${sqlString(JSON.stringify(doc.data))}, ${doc.updatedAt}, 0, ${seq}) ON CONFLICT (collection, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, deleted = 0, seq = excluded.seq;`,
    );
  }
  lines.push(`UPDATE meta SET v = ${seq} WHERE k = 'seq';`);

  const dir = await mkdtemp(path.join(tmpdir(), "moonshine-import-"));
  const sqlPath = path.join(dir, "import.sql");
  await writeFile(sqlPath, lines.join("\n"), "utf8");
  try {
    console.log(wranglerD1(["execute", "moonshine", "--remote", "--file", sqlPath]));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  console.log(`Imported ${docs.length} docs into the remote database:`);
  for (const [collection, count] of Object.entries(counts).sort()) {
    console.log(`  ${collection}: ${count}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
