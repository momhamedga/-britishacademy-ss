import { readdirSync, readFileSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { neon } from "@neondatabase/serverless";

function loadDatabaseUrl() {
  if (process.env.DATABASE_URL?.trim()) {
    return process.env.DATABASE_URL.trim();
  }
  const envPath = resolve(".env.local");
  if (existsSync(envPath)) {
    const content = readFileSync(envPath, "utf8");
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq === -1) continue;
      const key = line.slice(0, eq).trim();
      if (key !== "DATABASE_URL") continue;
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (val) return val;
    }
  }
  return "";
}

const ifConfigured = process.argv.includes("--if-configured");
const databaseUrl = loadDatabaseUrl();

if (!databaseUrl) {
  if (ifConfigured) {
    console.log("db:migrate skipped (DATABASE_URL is not configured).");
    process.exit(0);
  }
  console.error("db:migrate failed: DATABASE_URL is missing from the environment and .env.local.");
  process.exit(1);
}

const migrationsDir = resolve("migrations");
const files = readdirSync(migrationsDir)
  .filter((name) => /^\d+_.*\.sql$/i.test(name))
  .sort((a, b) => a.localeCompare(b));

const sql = neon(databaseUrl);

await sql.query(`
  CREATE TABLE IF NOT EXISTS public.schema_migrations (
    filename text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT NOW()
  );
`);

const existingRows = await sql.query(`SELECT filename FROM public.schema_migrations`);
const appliedSet = new Set(existingRows.map((row) => String(row.filename)));

let newlyApplied = 0;
for (const filename of files) {
  if (appliedSet.has(filename)) {
    console.log(`skip  ${filename} (already applied)`);
    continue;
  }
  const statement = readFileSync(join(migrationsDir, filename), "utf8").trim();
  if (!statement) {
    console.log(`skip  ${filename} (empty)`);
    continue;
  }
  console.log(`apply ${filename}`);
  await sql.query(statement);
  await sql.query(`INSERT INTO public.schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING`, [filename]);
  newlyApplied += 1;
}

console.log(`db:migrate complete (${newlyApplied} applied, ${appliedSet.size} already present).`);
