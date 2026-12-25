import { Injectable, NotFoundException } from "@nestjs/common";
import type { Pool } from "pg";
import type { OutletScope } from "../identity/outlet-session.guard";
import { withTenantScope } from "../identity/tenant-transaction";
import { PosSalesService } from "../pos-sales/pos-sales.service";
import { QrService } from "../qr-menu/qr.service";
import { kolkataClock } from "../voice/voice-config";
import { VoicePolicyStore, withinHours } from "../voice/voice-policy.store";
import type {
  ActivityTotals,
  DishActivity,
  PilotReport,
  PilotVoice,
} from "./pilot-report.dto";

type ActivityRow = {
  dish_id: string;
  dish_name: string;
  kind: keyof ActivityTotals;
  count: number;
};

@Injectable()
export class PilotReportService {
  constructor(
    private readonly sales: PosSalesService,
    private readonly voice: VoicePolicyStore,
    private readonly qr: QrService,
  ) {}

  async report(pool: Pool, scope: OutletScope): Promise<PilotReport> {
    const now = Date.now();
    const { day: to, month } = kolkataClock(now);
    const from = kolkataClock(now - 6 * 86400_000).day;
    const [sales, voice, meta, qr] = await Promise.all([
      this.sales.report(pool, scope, { from, to }),
      this.voice.admin(pool, scope),
      withTenantScope(pool, scope, async (client) => {
        const args = [scope.tenantId, scope.outletId];
        const events = await client.query<ActivityRow>(
          `SELECT dish_id,(array_agg(dish_name ORDER BY created_at DESC))[1] AS dish_name,
            kind,count(*)::int AS count FROM reporting.activity
           WHERE tenant_id=$1 AND outlet_id=$2
             AND created_at >= ($3::date::timestamp AT TIME ZONE 'Asia/Kolkata')
             AND created_at < (($4::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata')
           GROUP BY dish_id,kind`,
          [...args, from, to],
        );
        const {
          rows: [latest],
        } = await client.query<{
          activity_at: Date | null;
          published_at: Date | null;
          email: PilotVoice["email"] | null;
        }>(
          `SELECT
            (SELECT max(created_at) FROM reporting.activity WHERE tenant_id=$1 AND outlet_id=$2) AS activity_at,
            (SELECT v.created_at FROM catalogue.current_menu_versions p JOIN catalogue.menu_versions v
              ON v.tenant_id=p.tenant_id AND v.outlet_id=p.outlet_id AND v.version=p.version
              WHERE p.tenant_id=$1 AND p.outlet_id=$2) AS published_at,
            (SELECT CASE WHEN status='sending' AND attempted_at < now()-interval '2 minutes'
              THEN 'unconfirmed' ELSE status END
              FROM reporting.voice_alerts WHERE tenant_id=$1 AND outlet_id=$2 AND allowance_month=$3::date) AS email`,
          [...args, month],
        );
        return { rows: events.rows, latest };
      }),
      this.qr.status(pool, scope),
    ]);
    let unavailableDishes: number | null = null;
    if (qr.qr) {
      const menu = await this.qr
        .read(pool, qr.qr.code, "en")
        .catch((error: unknown) => {
          if (error instanceof NotFoundException) return null;
          throw error;
        });
      const overlay = menu?.menu?.availability;
      unavailableDishes =
        overlay?.dishes.filter(({ status }) => status !== "available").length ??
        null;
    }
    const activity: ActivityTotals = {
      asked: 0,
      recommended: 0,
      saved: 0,
      helpful: 0,
      unhelpful: 0,
    };
    const dishes = new Map<string, DishActivity>();
    function dish(dishId: string, name: string) {
      const current = dishes.get(dishId) ?? {
        dishId,
        name,
        asked: 0,
        recommended: 0,
        saved: 0,
        netUnits: null,
      };
      dishes.set(dishId, current);
      return current;
    }
    for (const row of meta.rows) {
      activity[row.kind] += row.count;
      if (
        row.kind === "asked" ||
        row.kind === "recommended" ||
        row.kind === "saved"
      )
        dish(row.dish_id, row.dish_name)[row.kind] += row.count;
    }
    for (const item of sales.items) {
      if (!item.dishId || !item.dishName) continue;
      const current = dish(item.dishId, item.dishName);
      current.netUnits = String(
        BigInt(current.netUnits ?? 0) + BigInt(item.netUnits),
      );
    }
    const allocation =
      voice.monthlyMinutes > 0
        ? (voice.usedMs + voice.reservedMs) / (voice.monthlyMinutes * 60_000)
        : 0;
    return {
      from,
      to,
      asOf: new Date(now).toISOString(),
      lastActivityAt: meta.latest.activity_at?.toISOString() ?? null,
      activity,
      dishes: [...dishes.values()].sort(
        (a, b) =>
          b.asked +
            b.recommended +
            b.saved -
            a.asked -
            a.recommended -
            a.saved || a.name.localeCompare(b.name),
      ),
      sales: {
        freshness: sales.freshness,
        lastEventAt: sales.lastEventAt,
        lastImportAt: sales.lastImportAt,
        totals: sales.totals,
      },
      menu: {
        qrReady: Boolean(qr.qr && meta.latest.published_at),
        publishedAt: meta.latest.published_at?.toISOString() ?? null,
        unavailableDishes,
      },
      voice: {
        status: voice.platformPaused
          ? "platform_paused"
          : voice.paused
            ? "outlet_paused"
            : withinHours(voice, now)
              ? "enabled"
              : "outside_hours",
        monthlyMinutes: voice.monthlyMinutes,
        usedMs: voice.usedMs,
        reservedMs: voice.reservedMs,
        allowance:
          allocation >= 1
            ? "at_cap"
            : allocation >= 0.8
              ? "near_cap"
              : "normal",
        email: meta.latest.email ?? "none",
      },
    };
  }
}
