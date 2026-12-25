import console from "node:console";
import process from "node:process";
import { readFile } from "node:fs/promises";
import pg from "pg";

const connectionString = process.env.BILLING_OPERATOR_DATABASE_URL;
if (!connectionString || !process.argv[2]) {
  console.error(
    "Set BILLING_OPERATOR_DATABASE_URL and supply a private operation JSON file.",
  );
  process.exit(1);
}
const client = new pg.Client({
  connectionString,
  connectionTimeoutMillis: 5000,
});
try {
  const { id, tenantId, outletId, period, kind, details } = JSON.parse(
    await readFile(process.argv[2], "utf8"),
  );
  await client.connect();
  const { rows } = await client.query(
    "SELECT billing.record($1,$2,$3,$4,$5,$6) AS recorded",
    [id, tenantId, outletId, period, kind, JSON.stringify(details)],
  );
  console.log(
    rows[0].recorded
      ? "Billing operation recorded."
      : "Billing operation already recorded.",
  );
} catch (error) {
  console.error("Billing operation failed.", error.code ?? error.name);
  process.exitCode = 1;
} finally {
  await client.end();
}
