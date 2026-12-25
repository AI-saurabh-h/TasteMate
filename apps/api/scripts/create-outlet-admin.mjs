import console from "node:console";
import process from "node:process";
import pg from "pg";
import { hashPassword } from "../dist/identity/password.js";
import { readPassword } from "./password-stdin.mjs";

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

const passwordHash = await hashPassword(await readPassword(12));
const client = new pg.Client({ connectionString });
await client.connect();

try {
  const { rows } = await client.query(
    "SELECT id FROM platform.create_restaurant_manager($1,$2,$3,$4)",
    [
      username,
      useExistingOutlet ? null : outletArgument,
      existingOutletId ?? null,
      passwordHash,
    ],
  );
  console.log(`Created outlet admin for ${rows[0].id}.`);
} catch (error) {
  if (error?.code === "23505") {
    throw new Error("This login ID or outlet already has an admin account.");
  }
  throw error;
} finally {
  await client.end();
}
