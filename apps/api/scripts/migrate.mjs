import console from "node:console";
import process from "node:process";
import { URL } from "node:url";
import { readFile, readdir } from "node:fs/promises";
import pg from "pg";

const connectionString = process.env.DATABASE_MIGRATION_URL;
if (!connectionString) {
  throw new Error("Set DATABASE_MIGRATION_URL for the migration connection.");
}

const directory = new URL("../migrations/", import.meta.url);
const files = (await readdir(directory))
  .filter((file) => /^\d{4}_.+\.sql$/.test(file))
  .sort();
const client = new pg.Client({ connectionString });
await client.connect();

try {
  await client.query("BEGIN");
  await client.query("SELECT pg_advisory_xact_lock(730301)");
  await client.query(`
    CREATE TABLE IF NOT EXISTS public.tastemate_migrations (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  for (const file of files) {
    const result = await client.query(
      "SELECT 1 FROM public.tastemate_migrations WHERE name = $1",
      [file],
    );
    if (result.rowCount === 0) {
      await client.query(await readFile(new URL(file, directory), "utf8"));
      await client.query(
        "INSERT INTO public.tastemate_migrations (name) VALUES ($1)",
        [file],
      );
      console.log(`Applied ${file}`);
    }
  }
  await client.query("COMMIT");
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.end();
}
