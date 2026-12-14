import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Pool } from "pg";
import type { OutletScope } from "../identity/outlet-session.guard";
import { withTenantScope } from "../identity/tenant-transaction";
import type {
  StaffDishAvailability,
  UpdateDishAvailability,
} from "./availability.dto";

@Injectable()
export class AvailabilityService {
  read(pool: Pool, scope: OutletScope) {
    return withTenantScope(pool, scope, async (client) => {
      const { rows } = await client.query<
        StaffDishAvailability & { version: number }
      >(
        `SELECT menu.version, dish.item->>'id' AS "dishId", dish.item->>'name' AS name,
          coalesce(st.revision, 0) AS revision,
          CASE WHEN st.stock = 'today' AND st.sold_out_until <= statement_timestamp()
            THEN 'available' ELSE coalesce(st.stock, 'available') END AS stock,
          left(st.service_from::text, 5) AS "serviceFrom", left(st.service_to::text, 5) AS "serviceTo",
          catalogue.dish_service_status(st.stock, st.sold_out_until,
            st.service_from, st.service_to, statement_timestamp()) AS status
         FROM catalogue.current_menu_versions AS pointer
         JOIN catalogue.menu_versions AS menu USING (tenant_id, outlet_id, version)
         CROSS JOIN LATERAL jsonb_array_elements(menu.snapshot->'dishes') WITH ORDINALITY AS dish(item, ordinality)
         LEFT JOIN catalogue.dish_availability AS st ON st.tenant_id = menu.tenant_id
           AND st.outlet_id = menu.outlet_id AND st.dish_id = dish.item->>'id'
         WHERE menu.tenant_id = $1 AND menu.outlet_id = $2 ORDER BY dish.ordinality`,
        [scope.tenantId, scope.outletId],
      );
      return {
        version: rows[0]?.version ?? 0,
        dishes: rows.map(
          ({
            dishId,
            name,
            revision,
            stock,
            serviceFrom,
            serviceTo,
            status,
          }) => ({
            dishId,
            name,
            revision,
            stock,
            serviceFrom,
            serviceTo,
            status,
          }),
        ),
      };
    });
  }

  update(
    pool: Pool,
    scope: OutletScope,
    dishId: string,
    input: UpdateDishAvailability,
  ) {
    if (
      (input.serviceFrom === null) !== (input.serviceTo === null) ||
      (input.serviceFrom !== null && input.serviceFrom === input.serviceTo)
    )
      throw new BadRequestException(
        "Enter two different serving times, or leave both blank.",
      );
    return withTenantScope(pool, scope, async (client) => {
      const scopeParams = [scope.tenantId, scope.outletId, dishId];
      const { rowCount } = await client.query(
        `SELECT 1 FROM catalogue.current_menu_versions AS pointer
         JOIN catalogue.menu_versions AS menu USING (tenant_id, outlet_id, version)
         WHERE menu.tenant_id = $1 AND menu.outlet_id = $2
           AND menu.snapshot->'dishes' @> jsonb_build_array(jsonb_build_object('id', $3::text))
         FOR SHARE OF pointer`,
        scopeParams,
      );
      if (!rowCount)
        throw new NotFoundException(
          "This dish is no longer on the published menu.",
        );
      const { rows } = await client.query<{ revision: number }>(
        `WITH settings AS (
           SELECT $4::text AS stock, CASE WHEN $4 = 'today' THEN
             (date_trunc('day', statement_timestamp() AT TIME ZONE 'Asia/Kolkata') + interval '1 day')
               AT TIME ZONE 'Asia/Kolkata' END AS until_at
         ), edited AS (
           UPDATE catalogue.dish_availability AS existing SET
             revision = existing.revision + 1, stock = settings.stock,
             sold_out_until = settings.until_at, service_from = $5, service_to = $6,
             updated_by = $7, updated_at = now()
           FROM settings WHERE existing.tenant_id = $1 AND existing.outlet_id = $2
             AND existing.dish_id = $3 AND existing.revision = $8
           RETURNING existing.revision
         ), inserted AS (
           INSERT INTO catalogue.dish_availability
             (tenant_id, outlet_id, dish_id, revision, stock, sold_out_until, service_from, service_to, updated_by)
           SELECT $1, $2, $3, 1, stock, until_at, $5, $6, $7 FROM settings WHERE $8 = 0
           ON CONFLICT (tenant_id, outlet_id, dish_id) DO NOTHING RETURNING revision
         ) SELECT revision FROM edited UNION ALL SELECT revision FROM inserted`,
        [
          ...scopeParams,
          input.stock,
          input.serviceFrom,
          input.serviceTo,
          scope.principalId,
          input.revision,
        ],
      );
      if (!rows[0])
        throw new ConflictException(
          "Availability changed. Refresh and try again.",
        );
      return rows[0];
    });
  }
}
