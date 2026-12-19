import { purchasedVoiceMinutes } from "../billing/billing-access";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  HttpException,
  HttpStatus,
} from "@nestjs/common";
import type { Pool, PoolClient } from "pg";
import type { OutletScope } from "../identity/outlet-session.guard";
import {
  withTenantScope,
  withTransaction,
} from "../identity/tenant-transaction";
import { kolkataClock, leaseMs, plan, platformEnabled } from "./voice-config";
import type { UpdateVoicePolicy, VoicePlatformPolicy } from "./voice-dto";

export interface VoiceScope {
  tenantId: string;
  outletId: string;
}

export interface AdmissionPolicy extends VoiceScope {
  revision: number;
  paused: boolean;
  opensMinute: number | null;
  closesMinute: number | null;
  hourlyStarts: number | null;
  platformRevision: number;
  platformPaused: boolean;
}

export function withinHours(
  policy: Pick<AdmissionPolicy, "opensMinute" | "closesMinute">,
  now: number,
) {
  const { opensMinute: opens, closesMinute: closes } = policy;
  if (opens === null || closes === null)
    return opens === null && closes === null;
  const { minute } = kolkataClock(now);
  return opens < closes
    ? minute >= opens && minute < closes
    : minute >= opens || minute < closes;
}

async function usageScope(client: PoolClient, scope: VoiceScope) {
  await client.query(
    `SELECT set_config('tastemate.voice_tenant', $1::uuid::text, true),
             set_config('tastemate.voice_outlet', $2::uuid::text, true)`,
    [scope.tenantId, scope.outletId],
  );
}

async function usageTotals(
  client: PoolClient,
  scope: VoiceScope,
  month: string,
) {
  const { rows } = await client.query<{ used: string; held: string }>(
    `SELECT coalesce(sum(billed_ms),0) AS used,
       coalesce(sum(reserved_ms) FILTER (WHERE billed_ms IS NULL),0) AS held
       FROM voice.usage WHERE tenant_id=$1 AND outlet_id=$2 AND allowance_month=$3`,
    [scope.tenantId, scope.outletId, month],
  );
  return { usedMs: Number(rows[0].used), reservedMs: Number(rows[0].held) };
}

@Injectable()
export class VoicePolicyStore {
  async forQr(pool: Pool | PoolClient, code: string) {
    const { rows } = await pool.query<AdmissionPolicy>(
      `SELECT tenant_id AS "tenantId", outlet_id AS "outletId", revision, paused,
       opens_minute AS "opensMinute", closes_minute AS "closesMinute", hourly_starts AS "hourlyStarts",
       platform_revision AS "platformRevision", platform_paused AS "platformPaused"
       FROM voice.policy_for_qr($1)`,
      [code],
    );
    return rows[0];
  }

  async admin(pool: Pool, scope: OutletScope) {
    return withTenantScope(pool, scope, async (client) => {
      const limits = plan();
      const { rows } = await client.query<UpdateVoicePolicy>(
        `SELECT revision, paused, opens_minute AS "opensMinute", closes_minute AS "closesMinute",
                hourly_starts AS "hourlyStarts"
         FROM voice.outlet_policy WHERE tenant_id=$1 AND outlet_id=$2`,
        [scope.tenantId, scope.outletId],
      );
      const platform = await client.query<{ paused: boolean }>(
        "SELECT paused FROM voice.platform_policy",
      );
      await usageScope(client, scope);
      const month = kolkataClock(Date.now()).month;
      return {
        revision: rows[0]?.revision ?? 0,
        paused: rows[0]?.paused ?? true,
        opensMinute: rows[0]?.opensMinute ?? null,
        closesMinute: rows[0]?.closesMinute ?? null,
        hourlyStarts: Math.min(
          rows[0]?.hourlyStarts ?? limits.hourly,
          limits.hourly,
        ),
        platformPaused: !platformEnabled() || platform.rows[0].paused,
        monthlyMinutes: await purchasedVoiceMinutes(
          client,
          month,
          limits.monthlyMinutes,
        ),
        planHourlyStarts: limits.hourly,
        ...(await usageTotals(client, scope, month)),
      };
    });
  }

  save(pool: Pool, scope: OutletScope, input: UpdateVoicePolicy) {
    if (
      (input.opensMinute === null) !== (input.closesMinute === null) ||
      (input.opensMinute !== null &&
        input.opensMinute === input.closesMinute) ||
      input.hourlyStarts > plan().hourly
    )
      throw new BadRequestException(
        "Set a valid voice window and an hourly limit within the plan.",
      );
    return withTenantScope(pool, scope, async (client) => {
      const params = [
        scope.tenantId,
        scope.outletId,
        input.revision,
        input.paused,
        input.opensMinute,
        input.closesMinute,
        input.hourlyStarts,
        scope.principalId,
      ];
      const saved =
        input.revision === 0
          ? await client.query(
              `INSERT INTO voice.outlet_policy (tenant_id,outlet_id,revision,paused,opens_minute,closes_minute,hourly_starts,updated_by)
             VALUES ($1,$2,$3 + 1,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
              params,
            )
          : await client.query(
              `UPDATE voice.outlet_policy SET revision=revision+1,paused=$4,opens_minute=$5,closes_minute=$6,hourly_starts=$7,
              updated_by=$8,updated_at=now() WHERE tenant_id=$1 AND outlet_id=$2 AND revision=$3`,
              params,
            );
      if (!saved.rowCount)
        throw new ConflictException(
          "The voice settings changed. Refresh and try again.",
        );
    });
  }

  async platform(pool: Pool) {
    const { rows } = await pool.query<VoicePlatformPolicy>(
      "SELECT revision,paused FROM voice.platform_policy",
    );
    return rows[0];
  }

  async savePlatform(pool: Pool, input: VoicePlatformPolicy) {
    const { rows } = await pool.query<VoicePlatformPolicy>(
      "UPDATE voice.platform_policy SET paused=$2, revision=revision+1 WHERE revision=$1 RETURNING revision,paused",
      [input.revision, input.paused],
    );
    if (!rows[0])
      throw new ConflictException("The platform voice settings changed.");
    return rows[0];
  }

  reserve(
    pool: Pool,
    scope: VoiceScope,
    leaseId: string,
    connectionId: string,
    month: string,
    checkPolicy: (client: PoolClient) => Promise<unknown>,
  ) {
    return withTransaction(pool, async (client) => {
      await usageScope(client, scope);
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`voice/${scope.outletId}`],
      );
      await checkPolicy(client);
      const totals = await usageTotals(client, scope, month);
      const minutes = await purchasedVoiceMinutes(
        client,
        month,
        plan().monthlyMinutes,
      );
      if (totals.usedMs + totals.reservedMs + leaseMs > minutes * 60_000)
        throw new HttpException(
          "The monthly voice allowance has been reached.",
          HttpStatus.TOO_MANY_REQUESTS,
        );
      await client.query(
        `INSERT INTO voice.usage(tenant_id,outlet_id,lease_id,connection_id,allowance_month,reserved_ms)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [scope.tenantId, scope.outletId, leaseId, connectionId, month, leaseMs],
      );
    });
  }

  reconnect(
    pool: Pool,
    scope: VoiceScope,
    leaseId: string,
    connectionId: string,
  ) {
    return withTransaction(pool, async (client) => {
      await usageScope(client, scope);
      const { rowCount } = await client.query(
        `UPDATE voice.usage SET connection_id=$4
         WHERE tenant_id=$1 AND outlet_id=$2 AND lease_id=$3 AND event_id IS NULL`,
        [scope.tenantId, scope.outletId, leaseId, connectionId],
      );
      if (!rowCount)
        throw new ConflictException("The voice reservation has ended.");
    });
  }

  settle(
    pool: Pool,
    scope: VoiceScope,
    leaseId: string,
    connectionId: string,
    eventId: string,
    estimate: number | (() => number),
  ) {
    return withTransaction(pool, async (client) => {
      await usageScope(client, scope);
      const args = [scope.tenantId, scope.outletId, leaseId];
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`voice/${scope.outletId}`],
      );
      const { rows } = await client.query<{
        event_id: string | null;
        billed_ms: number | null;
        connection_id: string;
        allowance_month: string;
        reserved_ms: number;
      }>(
        `SELECT event_id,billed_ms,connection_id,allowance_month::text,reserved_ms FROM voice.usage
         WHERE tenant_id=$1 AND outlet_id=$2 AND lease_id=$3 FOR UPDATE`,
        args,
      );
      if (!rows[0])
        throw new ConflictException("The voice reservation is unavailable.");
      if (rows[0].connection_id !== connectionId)
        throw new ConflictException(
          "A different connection owns this voice lease.",
        );
      if (rows[0].event_id) {
        if (
          rows[0].event_id !== eventId ||
          rows[0].billed_ms === null ||
          (typeof estimate === "number" && rows[0].billed_ms !== estimate)
        )
          throw new ConflictException(
            "A different usage receipt already exists.",
          );
        return { duplicate: true, billedMs: rows[0].billed_ms };
      }
      const existing = await client.query(
        "SELECT 1 FROM voice.usage WHERE tenant_id=$1 AND outlet_id=$2 AND event_id=$3",
        [scope.tenantId, scope.outletId, eventId],
      );
      if (existing.rowCount)
        throw new ConflictException(
          "The usage event is already associated with another lease.",
        );
      const billedMs = typeof estimate === "number" ? estimate : estimate();
      if (
        !Number.isSafeInteger(billedMs) ||
        billedMs < 0 ||
        billedMs > rows[0].reserved_ms
      )
        throw new ConflictException(
          "The receipt exceeds the voice reservation.",
        );
      await client.query(
        `UPDATE voice.usage SET event_id=$4,billed_ms=$5,settled_at=now()
         WHERE tenant_id=$1 AND outlet_id=$2 AND lease_id=$3`,
        [...args, eventId, billedMs],
      );
      const month = rows[0].allowance_month;
      const { usedMs } = await usageTotals(client, scope, month);
      const minutes = await purchasedVoiceMinutes(
        client,
        month,
        plan().monthlyMinutes,
      );
      const percent = Math.min(
        100,
        Math.floor((usedMs * 100) / (minutes * 60_000)),
      );
      if (minutes > 0 && percent >= 80) {
        await client.query(
          `INSERT INTO reporting.voice_alerts(tenant_id,outlet_id,allowance_month,percent)
           VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
          [scope.tenantId, scope.outletId, month, percent],
        );
      }
      return { duplicate: false, billedMs };
    });
  }
}
