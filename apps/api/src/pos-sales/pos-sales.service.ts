import {
  BadRequestException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
} from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { OutletScope } from "../identity/outlet-session.guard";
import { withTenantScope } from "../identity/tenant-transaction";
import { createWorkerQueue, deliverWorkerJob } from "../worker-delivery";
import { parsePosCsv, validSalesDate } from "./pos-csv";
import type {
  PosSalesReport,
  SalesDish,
  SalesImport,
  SalesItem,
  SalesPeriod,
  SalesTotals,
  SavePosMapping,
} from "./pos-sales.dto";

type ImportRow = Omit<SalesImport, "createdAt"> & { createdAt: Date };
const importFields = `id, state, row_count AS "rowCount",
  inserted_count AS "insertedCount", error, created_at AS "createdAt"`;

function showImport(row: ImportRow): SalesImport {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

function dateRange(period: SalesPeriod) {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const to = period.to ?? today;
  const from = period.from ?? `${to.slice(0, 7)}-01`;
  if (
    !validSalesDate(from) ||
    !validSalesDate(to) ||
    from > to ||
    Date.parse(to) - Date.parse(from) >= 366 * 86400_000
  )
    throw new BadRequestException(
      "Choose valid dates in a period of up to 366 days.",
    );
  return { from, to };
}

const periodEvents = `FROM sales.events e LEFT JOIN sales.item_mappings m
  ON m.tenant_id=e.tenant_id AND m.outlet_id=e.outlet_id AND m.pos_item_id=e.pos_item_id
  WHERE e.tenant_id=$1 AND e.outlet_id=$2
    AND e.occurred_at >= ($3::date::timestamp AT TIME ZONE 'Asia/Kolkata')
    AND e.occurred_at < (($4::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata')`;
const netFields = `COALESCE(sum(CASE WHEN e.status='completed' THEN e.quantity ELSE -e.quantity END),0)::text AS "netUnits",
  COALESCE(sum(CASE WHEN e.status='completed' THEN e.amount_paise ELSE -e.amount_paise END),0)::text AS "netPaise"`;

async function lock(client: PoolClient, outletId: string, read = false) {
  const acquire = read
    ? "pg_advisory_xact_lock_shared"
    : "pg_advisory_xact_lock";
  await client.query(`SELECT ${acquire}(hashtextextended($1, 0))`, [
    `pos-sales/${outletId}`,
  ]);
}

async function publishedDishes(client: PoolClient, scope: OutletScope) {
  const { rows } = await client.query<SalesDish>(
    `SELECT item->>'id' AS id, item->>'name' AS name
     FROM catalogue.current_menu_versions p JOIN catalogue.menu_versions v
       ON v.tenant_id=p.tenant_id AND v.outlet_id=p.outlet_id AND v.version=p.version
     CROSS JOIN LATERAL jsonb_array_elements(v.snapshot->'dishes') AS item
     WHERE p.tenant_id=$1 AND p.outlet_id=$2 ORDER BY name, id`,
    [scope.tenantId, scope.outletId],
  );
  return rows;
}

@Injectable()
export class PosSalesService implements OnModuleDestroy {
  private readonly queue = createWorkerQueue();

  onModuleDestroy() {
    this.queue.destroy();
  }

  private async enqueue(
    row: ImportRow,
    scope: OutletScope,
  ): Promise<SalesImport> {
    if (row.state !== "queued") return showImport(row);
    try {
      await deliverWorkerJob(this.queue, {
        kind: "pos_sales",
        job_id: row.id,
        tenant_id: scope.tenantId,
      });
      return showImport(row);
    } catch {
      return { ...showImport(row), deliveryPending: true };
    }
  }

  async upload(
    pool: Pool,
    scope: OutletScope,
    contents: Buffer,
    filename: string,
  ) {
    if (!/\.csv$/i.test(filename))
      throw new BadRequestException("Choose a sales CSV.");
    const { rowCount, events } = parsePosCsv(contents, scope.outletId);
    const checksum = createHash("sha256").update(contents).digest("hex");
    const row = await withTenantScope(pool, scope, async (client) => {
      await lock(client, scope.outletId);
      const keys = [scope.tenantId, scope.outletId];
      const existing = await client.query<ImportRow>(
        `SELECT ${importFields} FROM sales.imports
         WHERE tenant_id=$1 AND outlet_id=$2 AND checksum=$3 AND state<>'failed'`,
        [...keys, checksum],
      );
      if (existing.rows[0]) return existing.rows[0];
      const id = randomUUID();
      await client.query(
        "INSERT INTO identity.worker_jobs (id, tenant_id, outlet_id, principal_id) VALUES ($1,$2,$3,$4)",
        [id, ...keys, scope.principalId],
      );
      const inserted = await client.query<ImportRow>(
        `INSERT INTO sales.imports (id, tenant_id, outlet_id, checksum, events, row_count)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${importFields}`,
        [id, ...keys, checksum, JSON.stringify(events), rowCount],
      );
      return inserted.rows[0];
    });
    return this.enqueue(row, scope);
  }

  async retry(pool: Pool, scope: OutletScope, id: string) {
    const { rows } = await withTenantScope(pool, scope, (client) =>
      client.query<ImportRow>(
        `SELECT ${importFields} FROM sales.imports WHERE tenant_id=$1 AND outlet_id=$2 AND id=$3`,
        [scope.tenantId, scope.outletId, id],
      ),
    );
    if (!rows[0]) throw new NotFoundException("Sales import is unavailable.");
    return this.enqueue(rows[0], scope);
  }

  async map(pool: Pool, scope: OutletScope, input: SavePosMapping) {
    await withTenantScope(pool, scope, async (client) => {
      await lock(client, scope.outletId);
      const keys = [scope.tenantId, scope.outletId, input.posItemId];
      if (input.dishId === null) {
        await client.query(
          "DELETE FROM sales.item_mappings WHERE tenant_id=$1 AND outlet_id=$2 AND pos_item_id=$3",
          keys,
        );
        return;
      }
      const dish = (await publishedDishes(client, scope)).find(
        ({ id }) => id === input.dishId,
      );
      if (!dish)
        throw new NotFoundException(
          "Choose a dish from this restaurant’s published menu.",
        );
      await client.query(
        `INSERT INTO sales.item_mappings (tenant_id, outlet_id, pos_item_id, dish_id, dish_name)
         VALUES ($1,$2,$3,$4,$5) ON CONFLICT (tenant_id, outlet_id, pos_item_id)
         DO UPDATE SET dish_id=EXCLUDED.dish_id, dish_name=EXCLUDED.dish_name, updated_at=now()`,
        [...keys, dish.id, dish.name],
      );
    });
  }

  async report(
    pool: Pool,
    scope: OutletScope,
    period: SalesPeriod,
  ): Promise<PosSalesReport> {
    const { from, to } = dateRange(period);
    return withTenantScope(pool, scope, async (client) => {
      await lock(client, scope.outletId, true);
      const keys = [scope.tenantId, scope.outletId];
      const range = [...keys, from, to];
      const totals = await client.query<SalesTotals>(
        `SELECT count(DISTINCT e.order_key) FILTER (WHERE e.status='completed')::int AS "completedOrders",
          count(*) FILTER (WHERE e.status='completed')::int AS "completedLines",
          count(*) FILTER (WHERE e.status='refund')::int AS "refundEvents",
          count(*) FILTER (WHERE e.status='void')::int AS "voidEvents",
          count(*) FILTER (WHERE m.id IS NOT NULL)::int AS "mappedEvents",
          count(*) FILTER (WHERE m.id IS NULL)::int AS "unmappedEvents",
          COALESCE(sum(e.amount_paise) FILTER (WHERE e.status='completed'),0)::text AS "grossPaise",
          COALESCE(sum(e.amount_paise) FILTER (WHERE e.status='refund'),0)::text AS "refundedPaise",
          COALESCE(sum(e.amount_paise) FILTER (WHERE e.status='void'),0)::text AS "voidedPaise",
          ${netFields} ${periodEvents}`,
        range,
      );
      const items = await client.query<SalesItem>(
        `SELECT e.pos_item_id AS "posItemId", m.dish_id AS "dishId", m.dish_name AS "dishName",
          count(*)::int AS "eventCount", ${netFields} ${periodEvents}
         GROUP BY e.pos_item_id,m.dish_id,m.dish_name ORDER BY m.dish_id IS NOT NULL,e.pos_item_id`,
        range,
      );
      const {
        rows: [freshness],
      } = await client.query<{ event_at: Date | null; import_at: Date | null }>(
        `SELECT (SELECT max(occurred_at) FROM sales.events WHERE tenant_id=$1 AND outlet_id=$2) AS event_at,
           (SELECT max(finished_at) FROM sales.imports WHERE tenant_id=$1 AND outlet_id=$2
              AND state='applied') AS import_at`,
        keys,
      );
      const imports = await client.query<ImportRow>(
        `SELECT ${importFields} FROM sales.imports WHERE tenant_id=$1 AND outlet_id=$2
         ORDER BY created_at DESC, id LIMIT 10`,
        keys,
      );
      return {
        outletId: scope.outletId,
        from,
        to,
        freshness: !freshness.event_at
          ? "missing"
          : Date.now() - freshness.event_at.getTime() > 48 * 3600_000
            ? "stale"
            : "current",
        lastEventAt: freshness.event_at?.toISOString() ?? null,
        lastImportAt: freshness.import_at?.toISOString() ?? null,
        totals: totals.rows[0],
        items: items.rows,
        dishes: await publishedDishes(client, scope),
        imports: imports.rows.map(showImport),
      };
    });
  }
}
