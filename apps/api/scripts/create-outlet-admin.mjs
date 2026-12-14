import console from "node:console";
import process from "node:process";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { hashPassword } from "../dist/identity/password.js";

const [login, outletArgument, existingOutletId] = process.argv.slice(2);
const username = login?.toLowerCase();
const useExistingOutlet = outletArgument === "--outlet-id";
const connectionString = process.env.DATABASE_MIGRATION_URL;
if (
  !username?.match(/^[a-z0-9][a-z0-9._-]{2,63}$/) ||
  !outletArgument?.trim() ||
  useExistingOutlet !== Boolean(existingOutletId) ||
  !connectionString ||
  process.stdin.isTTY
) {
  throw new Error(
    "Set DATABASE_MIGRATION_URL and pipe the password on stdin. Use LOGIN OUTLET_NAME or LOGIN --outlet-id UUID.",
  );
}

process.stdin.setEncoding("utf8");
let input = "";
for await (const chunk of process.stdin) {
  input += chunk;
  if (input.length > 258) throw new Error("Password is too long.");
}
const password = input.replace(/\r?\n$/, "");
if (password.length < 12 || password.length > 256 || /[\r\n]/.test(password)) {
  throw new Error(
    "Choose a single-line password between 12 and 256 characters.",
  );
}

const passwordHash = await hashPassword(password);
const client = new pg.Client({ connectionString });
await client.connect();

try {
  await client.query("BEGIN");
  await client.query("LOCK TABLE identity.outlets IN SHARE ROW EXCLUSIVE MODE");
  const { rows: installed } = await client.query(
    "SELECT id FROM identity.outlets LIMIT 2",
  );
  if (
    installed.length > 1 ||
    (installed.length === 1 &&
      (!useExistingOutlet || installed[0].id !== existingOutletId))
  ) {
    throw new Error(
      "This installation supports one restaurant. Use the existing outlet.",
    );
  }
  let outlet;
  if (useExistingOutlet) {
    const result = await client.query(
      "SELECT id, tenant_id FROM identity.outlets WHERE id = $1",
      [existingOutletId],
    );
    outlet = result.rows[0];
    if (!outlet) throw new Error("The specified outlet does not exist.");
  } else {
    const name = outletArgument.trim();
    const tenant = await client.query(
      "INSERT INTO identity.tenants (name) VALUES ($1) RETURNING id",
      [name],
    );
    const result = await client.query(
      "INSERT INTO identity.outlets (tenant_id, name) VALUES ($1, $2) RETURNING id, tenant_id",
      [tenant.rows[0].id, name],
    );
    outlet = result.rows[0];
  }

  const principalId = randomUUID();
  await client.query(
    "INSERT INTO identity.principals (id, issuer, subject) VALUES ($1, 'local-password', $1::uuid::text)",
    [principalId],
  );
  await client.query(
    "INSERT INTO identity.outlet_grants (tenant_id, outlet_id, principal_id, role) VALUES ($1, $2, $3, 'manager')",
    [outlet.tenant_id, outlet.id, principalId],
  );
  await client.query(
    `INSERT INTO identity.outlet_admins (tenant_id, outlet_id, principal_id, username, password_hash)
     VALUES ($1, $2, $3, $4, $5)`,
    [outlet.tenant_id, outlet.id, principalId, username, passwordHash],
  );
  await client.query("COMMIT");
  console.log(`Created outlet admin for ${outlet.id}.`);
} catch (error) {
  await client.query("ROLLBACK");
  if (error?.code === "23505") {
    throw new Error("This login ID or outlet already has an admin account.");
  }
  throw error;
} finally {
  await client.end();
}
