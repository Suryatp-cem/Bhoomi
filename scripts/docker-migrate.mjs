import fs from "node:fs";
import path from "node:path";
import { Client } from "pg";

async function connectWithRetry(connectionString, retries = 10, delayMs = 2000) {
  let lastError;
  for (let attempt = 1; attempt <= retries; attempt++) {
    const client = new Client({ connectionString });
    try {
      await client.connect();
      return client;
    } catch (err) {
      lastError = err;
      console.warn(
        `[docker-migrate] Postgres not ready (attempt ${attempt}/${retries}): ${
          err instanceof Error ? err.message : String(err)
        }`
      );
      await client.end().catch(() => {});
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
  throw lastError;
}

async function runMigrations() {
  if (process.env.AUTO_MIGRATE === "false") {
    console.log("[docker-migrate] AUTO_MIGRATE=false — skipping migrations.");
    return;
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.warn("[docker-migrate] DATABASE_URL is not set — skipping migrations.");
    return;
  }

  const migrationsDir = path.resolve(process.cwd(), "db/migrations");
  if (!fs.existsSync(migrationsDir)) {
    console.warn(`[docker-migrate] Migrations directory not found: ${migrationsDir}`);
    return;
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  if (files.length === 0) {
    return;
  }

  const client = await connectWithRetry(databaseUrl);
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name       TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const { rows } = await client.query("SELECT name FROM schema_migrations ORDER BY name");
    const applied = new Set(rows.map((r) => r.name));
    let ran = 0;

    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
        await client.query("COMMIT");
        ran++;
        console.log(`[docker-migrate] Applied ${file}`);
      } catch (err) {
        await client.query("ROLLBACK");
        console.error(`[docker-migrate] Failed ${file} — rolled back.`);
        throw err;
      }
    }

    console.log(`[docker-migrate] Complete (${ran} applied, ${applied.size} skipped).`);
  } finally {
    await client.end();
  }
}

runMigrations().catch((err) => {
  console.error("[docker-migrate] Fatal error:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
