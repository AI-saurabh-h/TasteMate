import console from "node:console";
import process from "node:process";
import pg from "pg";
import { hashPassword } from "../dist/identity/password.js";
import { readPassword } from "./password-stdin.mjs";

const username = process.argv[2]?.toLowerCase();
const connectionString = process.env.DATABASE_MIGRATION_URL;
if (!username?.match(/^[a-z0-9][a-z0-9._-]{2,63}$/u) || !connectionString)
  throw new Error(
    "Set DATABASE_MIGRATION_URL, pass the operator login ID as an argument, and pipe the password on stdin.",
  );

const hash = await hashPassword(await readPassword(16));
const client = new pg.Client({ connectionString });
await client.connect();
try {
  await client.query(
    "INSERT INTO platform.operators (username, password_hash) VALUES ($1, $2)",
    [username, hash],
  );
  console.log("Created platform operator.");
} catch (error) {
  if (error?.code === "23505")
    throw new Error("This operator login ID already exists.");
  throw error;
} finally {
  await client.end();
}
