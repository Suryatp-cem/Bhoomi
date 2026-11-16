/**
 * Imports a CSV dataset into ml_datasets / ml_training_data.
 *
 *   npm run import:dataset -- --file data/sample_irrigation_dataset.csv --mapping data/mappings/synthetic-sample.json
 *   npm run import:dataset -- --file data/kaggle.csv --mapping data/mappings/kaggle.json --dry-run
 *
 * The mapping file says which CSV column feeds which ML column, and the unit of each
 * column. Values are converted to standard units and range-checked; rows that fail are
 * counted and listed, not silently dropped. Importing the same dataset name again
 * replaces its rows.
 */
import fs from "fs";
import path from "path";
import { Client } from "pg";
import { parseCsvObjects } from "./lib/csv";
import { buildTrainingRows, checkMappedColumns, type DatasetMapping } from "./lib/datasetImport";

function loadEnv(): void {
  const envFile = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envFile)) return;
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq < 1) continue;
    const key = t.slice(0, eq).trim();
    const val = t.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!(key in process.env)) process.env[key] = val;
  }
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const COLUMNS = [
  "dataset_id", "observed_at", "crop_type", "growth_stage", "soil_type", "soil_moisture", "soil_temperature",
  "air_temperature", "humidity", "rainfall_mm", "rain_forecast_mm", "wind_speed", "pressure", "water_level",
  "days_since_irrigation", "irrigation_needed", "water_volume_mm", "split", "raw",
] as const;

async function main(): Promise<void> {
  loadEnv();
  const file = arg("file");
  const mappingFile = arg("mapping");
  const dryRun = process.argv.includes("--dry-run");
  if (!file || !mappingFile) {
    console.error("Usage: npm run import:dataset -- --file <data.csv> --mapping <mapping.json> [--dry-run]");
    process.exit(1);
  }

  const mapping = JSON.parse(fs.readFileSync(path.resolve(mappingFile), "utf8")) as DatasetMapping;
  const { headers, records } = parseCsvObjects(fs.readFileSync(path.resolve(file), "utf8"));
  console.log(`Read ${records.length} rows and ${headers.length} columns from ${file}`);
  checkMappedColumns(headers, mapping);

  const result = buildTrainingRows(records, mapping);
  const needed = result.rows.filter((r) => r.irrigation_needed === true).length;
  const labelled = result.rows.filter((r) => r.irrigation_needed !== null).length;
  console.log(`Accepted ${result.rows.length} rows, rejected ${result.rejected.length}`);
  for (const r of result.rejected.slice(0, 10)) console.log(`  line ${r.line}: ${r.reason}`);
  if (result.rejected.length > 10) console.log(`  ... and ${result.rejected.length - 10} more`);
  console.log(`Split (${result.usedChronologicalSplit ? "by date" : "random, seed 42"}):`, result.splitCounts);
  if (labelled > 0) console.log(`Labels: ${needed} irrigation needed, ${labelled - needed} not needed (${Math.round((needed / labelled) * 100)}% positive)`);
  console.log("Empty values per column (%):", result.nullPercent);

  if (dryRun) { console.log("Dry run: nothing was written."); return; }
  if (result.rows.length === 0) { console.error("No usable rows. Nothing was written."); process.exit(1); }
  if (!process.env.DATABASE_URL) { console.error("DATABASE_URL is not set (.env.local)."); process.exit(1); }

  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("BEGIN");
    const ds = await client.query<{ id: number }>(
      `INSERT INTO ml_datasets (name, source, source_url, license, is_synthetic, description, column_mapping, row_count, rejected_rows, imported_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,NOW())
       ON CONFLICT (name) DO UPDATE SET source=EXCLUDED.source, source_url=EXCLUDED.source_url, license=EXCLUDED.license,
         is_synthetic=EXCLUDED.is_synthetic, description=EXCLUDED.description, column_mapping=EXCLUDED.column_mapping,
         row_count=EXCLUDED.row_count, rejected_rows=EXCLUDED.rejected_rows, imported_at=NOW()
       RETURNING id`,
      [mapping.name, mapping.source, mapping.sourceUrl ?? null, mapping.license ?? null, !!mapping.isSynthetic,
       mapping.description ?? null, JSON.stringify(mapping), result.rows.length, result.rejected.length],
    );
    const datasetId = ds.rows[0].id;
    await client.query("DELETE FROM ml_training_data WHERE dataset_id=$1", [datasetId]);

    const BATCH = 500;
    for (let i = 0; i < result.rows.length; i += BATCH) {
      const chunk = result.rows.slice(i, i + BATCH);
      const values: unknown[] = [];
      const placeholders = chunk.map((r, k) => {
        const rec = r as unknown as Record<string, unknown>;
        const base = k * COLUMNS.length;
        for (const c of COLUMNS) {
          if (c === "dataset_id") values.push(datasetId);
          else if (c === "raw") values.push(JSON.stringify(r.raw));
          else if (c === "water_volume_mm") values.push(r.water_volume_mm);
          else values.push(rec[c] ?? null);
        }
        return `(${COLUMNS.map((_, j) => `$${base + j + 1}`).join(",")})`;
      });
      await client.query(`INSERT INTO ml_training_data (${COLUMNS.join(",")}) VALUES ${placeholders.join(",")}`, values);
    }
    await client.query("COMMIT");
    console.log(`Saved dataset "${mapping.name}" (id ${datasetId}) with ${result.rows.length} rows.`);
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
