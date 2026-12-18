import { ForbiddenException } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";

export const entitlementStates = [
  "trial",
  "active",
  "grace",
  "suspended",
] as const;
type Entitlement = (typeof entitlementStates)[number];
export type GuestEntitlement = Entitlement | "unmanaged";

export async function guestEntitlement(pool: Pool | PoolClient, code: string) {
  const { rows } = await pool.query<{ state: Entitlement | null }>(
    "SELECT billing.guest_state($1) AS state",
    [code],
  );
  return (
    rows[0].state ??
    (process.env.PILOT_BILLING_ENFORCED === "true" ? "suspended" : "unmanaged")
  );
}

export function requireInteractive(state: GuestEntitlement) {
  if (state === "suspended")
    throw new ForbiddenException(
      "Menu browsing is available. Ask restaurant staff for help.",
    );
}

export function requireEntitledVoice(state: GuestEntitlement) {
  if (state === "suspended" || state === "grace")
    throw new ForbiddenException(
      "Voice is unavailable during this billing period.",
    );
}

export async function purchasedVoiceMinutes(
  client: PoolClient,
  month: string,
  fallback: number,
) {
  const { rows } = await client.query<{ minutes: number | null }>(
    "SELECT billing.voice_limit($1) AS minutes",
    [month],
  );
  return (
    rows[0].minutes ??
    (process.env.PILOT_BILLING_ENFORCED === "true" ? 0 : fallback)
  );
}
