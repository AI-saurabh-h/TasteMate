import { HttpException, HttpStatus } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";

export const tokenAllowanceMessage =
  "AI allowance is unavailable for this request. You can still browse the menu.";

export async function hasAiTokens(pool: Pool | PoolClient, code: string) {
  const { rows } = await pool.query<{ available: boolean | null }>(
    "SELECT billing.ai_tokens_available($1) AS available",
    [code],
  );
  return rows[0]?.available !== false;
}

export async function requireAiTokens(pool: Pool | PoolClient, code: string) {
  if (!(await hasAiTokens(pool, code)))
    throw new HttpException(
      tokenAllowanceMessage,
      HttpStatus.TOO_MANY_REQUESTS,
    );
}
