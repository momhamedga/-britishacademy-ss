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

function describeDatabase(urlString) {
  try {
    const parsed = new URL(urlString);
    const dbName = parsed.pathname.replace(/^\//, "") || "(default)";
    return `${parsed.hostname}/${dbName}`;
  } catch {
    return "(unparseable host)";
  }
}

export function splitSqlStatements(sqlText) {
  const statements = [];
  let current = "";
  let i = 0;
  let inSingleQuote = false;
  let inLineComment = false;
  let inBlockComment = false;
  let dollarTag = null;

  while (i < sqlText.length) {
    const ch = sqlText[i];
    const next = sqlText[i + 1];

    if (inLineComment) {
      current += ch;
      if (ch === "\n") inLineComment = false;
      i += 1;
      continue;
    }

    if (inBlockComment) {
      current += ch;
      if (ch === "*" && next === "/") {
        current += next;
        inBlockComment = false;
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }

    if (dollarTag !== null) {
      if (sqlText.startsWith(dollarTag, i)) {
        current += dollarTag;
        i += dollarTag.length;
        dollarTag = null;
        continue;
      }
      current += ch;
      i += 1;
      continue;
    }

    if (inSingleQuote) {
      current += ch;
      if (ch === "'") {
        if (next === "'") {
          current += next;
          i += 2;
          continue;
        }
        inSingleQuote = false;
      }
      i += 1;
      continue;
    }

    if (ch === "-" && next === "-") {
      current += "--";
      inLineComment = true;
      i += 2;
      continue;
    }

    if (ch === "/" && next === "*") {
      current += "/*";
      inBlockComment = true;
      i += 2;
      continue;
    }

    if (ch === "'") {
      current += ch;
      inSingleQuote = true;
      i += 1;
      continue;
    }

    if (ch === "$") {
      const match = sqlText.slice(i).match(/^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/);
      if (match) {
        dollarTag = match[0];
        current += dollarTag;
        i += dollarTag.length;
        continue;
      }
    }

    if (ch === ";") {
      const trimmed = current.trim();
      if (trimmed && !isCommentOnly(trimmed)) {
        statements.push(trimmed);
      }
      current = "";
      i += 1;
      continue;
    }

    current += ch;
    i += 1;
  }

  const tail = current.trim();
  if (tail && !isCommentOnly(tail)) {
    statements.push(tail);
  }
  return statements;
}

function isCommentOnly(sqlText) {
  const withoutBlock = sqlText.replace(/\/\*[\s\S]*?\*\//g, "");
  const withoutLine = withoutBlock.replace(/--[^\r\n]*/g, "");
  return withoutLine.trim().length === 0;
}

async function main() {
  const ifConfigured = process.argv.includes("--if-configured");
  const databaseUrl = loadDatabaseUrl();

  if (!databaseUrl) {
    if (ifConfigured) {
      console.log("db:migrate skipped (DATABASE_URL is not configured).");
      return;
    }
    console.error("db:migrate failed: DATABASE_URL is missing from the environment and .env.local.");
    process.exit(1);
  }

  console.log(`db:migrate target: ${describeDatabase(databaseUrl)}`);

  const migrationsDir = resolve("migrations");
  const files = readdirSync(migrationsDir)
    .filter((name) => /^\d+_.*\.sql$/i.test(name))
    .sort((a, b) => a.localeCompare(b));

  const sql = neon(databaseUrl);

  await sql.query(`
    CREATE TABLE IF NOT EXISTS public.schema_migrations (
      filename text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT NOW()
    )
  `);

  const existingRows = await sql.query(`SELECT filename FROM public.schema_migrations`);
  const appliedSet = new Set(existingRows.map((row) => String(row.filename)));

  let newlyApplied = 0;
  for (const filename of files) {
    if (appliedSet.has(filename)) {
      console.log(`skip  ${filename} (already applied)`);
      continue;
    }
    const content = readFileSync(join(migrationsDir, filename), "utf8");
    const statements = splitSqlStatements(content);
    if (statements.length === 0) {
      console.log(`skip  ${filename} (empty)`);
      continue;
    }
    console.log(`apply ${filename} (${statements.length} statement${statements.length === 1 ? "" : "s"})`);
    for (let idx = 0; idx < statements.length; idx += 1) {
      try {
        await sql.query(statements[idx]);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`db:migrate FAILED on ${filename} statement ${idx + 1}/${statements.length}: ${msg}`);
        process.exit(1);
      }
    }
    await sql.query(
      `INSERT INTO public.schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING`,
      [filename]
    );
    newlyApplied += 1;
  }

  console.log(`db:migrate complete (${newlyApplied} applied, ${appliedSet.size} already present).`);
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}` || process.argv[1]?.endsWith("migrate.mjs")) {
  await main();
}
