#!/usr/bin/env node
/**
 * scripts/migrate.ts
 * Run as: npx ts-node --skip-project scripts/migrate.ts
 * Or via: npm run migrate
 *
 * - Reads every *.sql file from db/migrations/ in numeric order.
 * - Wraps each migration in a transaction; a failure rolls back cleanly.
 * - Tracks applied migrations in schema_migrations; skips already-applied ones.
 * - Requires DATABASE_URL to be set in .env.local (loaded automatically via dotenv).
 */

import fs from "fs";
import path from "path";
import { Client } from "pg";

// Load .env.local so DATABASE_URL is available without a running Next.js server.
function loadEnv(): void {
  const envFile = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envFile)) return;
  const lines = fs.readFileSync(envFile, "utf8").split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx < 1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadEnv();

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error(
    "❌  DATABASE_URL is not set. Add it to .env.local:\n" +
    "    DATABASE_URL=postgresql://user:password@localhost:5432/bhoomi"
  );
  process.exit(1);
}

async function run(): Promise<void> {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();

  try {
    // Ensure the tracking table exists (outside any per-migration transaction).
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name       TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const migrationsDir = path.resolve(process.cwd(), "db/migrations");
    if (!fs.existsSync(migrationsDir)) {
      console.error(`❌  Migrations directory not found: ${migrationsDir}`);
      process.exit(1);
    }

    // Collect all .sql files, sorted by filename (numeric prefix ensures order).
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    if (files.length === 0) {
      console.log("ℹ️  No migration files found in db/migrations/");
      return;
    }

    // Fetch already-applied migrations.
    const { rows: applied } = await client.query<{ name: string }>(
      "SELECT name FROM schema_migrations ORDER BY name"
    );
    const appliedSet = new Set(applied.map((r) => r.name));

    let ran = 0;
    let skipped = 0;

    for (const file of files) {
      if (appliedSet.has(file)) {
        console.log(`  ⏭  ${file} (already applied)`);
        skipped++;
        continue;
      }

      const sqlPath = path.join(migrationsDir, file);
      const sql = fs.readFileSync(sqlPath, "utf8");

      console.log(`  ▶  ${file} …`);

      // Run each migration inside its own transaction.
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          "INSERT INTO schema_migrations (name) VALUES ($1)",
          [file]
        );
        await client.query("COMMIT");
        console.log(`  ✅ ${file} applied`);
        ran++;
      } catch (err) {
        await client.query("ROLLBACK");
        console.error(`\n❌  ${file} FAILED — rolled back.\n`);
        throw err;
      }
    }

    console.log(
      `\nDone. ${ran} migration(s) applied, ${skipped} skipped.\n`
    );
  } finally {
    await client.end();
  }
}

run().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
