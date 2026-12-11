import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const KEY_BYTES = 32;
const SALT_BYTES = 16;

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_BYTES, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await derive(password, salt);
  return `scrypt:${salt.toString("hex")}:${key.toString("hex")}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string | undefined,
): Promise<boolean> {
  const match = /^scrypt:([0-9a-f]{32}):([0-9a-f]{64})$/.exec(storedHash ?? "");
  const salt = match ? Buffer.from(match[1], "hex") : Buffer.alloc(SALT_BYTES);
  const expected = match
    ? Buffer.from(match[2], "hex")
    : Buffer.alloc(KEY_BYTES);
  const key = await derive(password, salt);
  return timingSafeEqual(key, expected) && Boolean(match);
}
