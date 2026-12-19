import { guestEntitlement } from "../billing/billing-access";
import { hasAiTokens } from "../billing/token-access";
import type { AvailabilityOverlay } from "../availability/availability.dto";
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomBytes } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { OutletScope } from "../identity/outlet-session.guard";
import { withTenantScope } from "../identity/tenant-transaction";
import { MediaStorage } from "../media/media-storage";
import type { Locale } from "../publication/publication.dto";
import {
  presentPublishedMenu,
  type Snapshot,
} from "../publication/publication.service";
import { type GuestQrMenu, qrCodePattern } from "./qr.dto";

type RestaurantSession = OutletScope & { outletName: string };
interface QrRow {
  code: string;
  issued_at: Date;
}

async function getQr(client: PoolClient, scope: OutletScope) {
  const { rows } = await client.query<QrRow>(
    "SELECT code, issued_at FROM catalogue.menu_qr WHERE tenant_id = $1 AND outlet_id = $2",
    [scope.tenantId, scope.outletId],
  );
  return rows[0]
    ? { code: rows[0].code, issuedAt: rows[0].issued_at.toISOString() }
    : null;
}

@Injectable()
export class QrService {
  constructor(private readonly storage: MediaStorage) {}

  status(pool: Pool, scope: OutletScope) {
    return withTenantScope(pool, scope, async (client) => ({
      qr: await getQr(client, scope),
    }));
  }

  rotate(pool: Pool, scope: RestaurantSession, currentCode?: string | null) {
    return withTenantScope(pool, scope, async (client) => {
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`menu-qr/${scope.outletId}`],
      );
      const current = await getQr(client, scope);
      if ((current?.code ?? null) !== (currentCode ?? null)) {
        throw new ConflictException(
          "The QR code changed. Reload before trying again.",
        );
      }
      const { rows } = await client.query<QrRow>(
        `INSERT INTO catalogue.menu_qr (tenant_id, outlet_id, code, restaurant_name)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (tenant_id, outlet_id) DO UPDATE SET
           code = EXCLUDED.code, restaurant_name = EXCLUDED.restaurant_name, issued_at = now()
         RETURNING code, issued_at`,
        [
          scope.tenantId,
          scope.outletId,
          randomBytes(12).toString("base64url"),
          scope.outletName,
        ],
      );
      return { code: rows[0].code, issuedAt: rows[0].issued_at.toISOString() };
    });
  }

  async read(
    pool: Pool,
    code: string,
    locale: Locale,
    { checkTokenAllowance = true } = {},
  ): Promise<GuestQrMenu> {
    if (!qrCodePattern.test(code))
      throw new NotFoundException("This menu link is unavailable.");
    const { rows } = await pool.query<{
      restaurant_name: string;
      version: number | null;
      snapshot: Snapshot | null;
      availability: AvailabilityOverlay | null;
    }>(
      "SELECT restaurant_name, version, snapshot, catalogue.qr_guest_availability($1) AS availability FROM catalogue.qr_guest_menu($1)",
      [code],
    );
    const row = rows[0];
    if (!row) throw new NotFoundException("This menu link is unavailable.");
    const entitlement = await guestEntitlement(pool, code);
    const browseOnly =
      entitlement === "suspended" ||
      (checkTokenAllowance && !(await hasAiTokens(pool, code)));
    return {
      restaurantName: row.restaurant_name,
      ...(browseOnly && {
        serviceMode: "browse_only" as const,
      }),
      ...(!browseOnly &&
        entitlement === "grace" && { serviceMode: "text_only" as const }),
      menu:
        row.version && row.snapshot
          ? presentPublishedMenu(
              {
                version: row.version,
                snapshot: row.snapshot,
                availability: row.availability,
              },
              locale,
            )
          : null,
    };
  }

  async availability(pool: Pool, code: string) {
    if (!qrCodePattern.test(code))
      throw new NotFoundException("This menu link is unavailable.");
    const { rows } = await pool.query<{
      availability: AvailabilityOverlay | null;
    }>("SELECT catalogue.qr_guest_availability($1) AS availability", [code]);
    if (!rows[0]?.availability)
      throw new NotFoundException("Availability is unavailable.");
    return rows[0].availability;
  }

  async asset(pool: Pool, code: string, id: string, part: string) {
    if (!qrCodePattern.test(code) || (part !== "display" && part !== "poster"))
      throw new NotFoundException("Media is unavailable.");
    const { rows } = await pool.query<{
      tenant_id: string;
      outlet_id: string;
      kind: "video" | "photo";
    }>(
      "SELECT tenant_id, outlet_id, kind FROM catalogue.qr_guest_asset($1, $2)",
      [code, id],
    );
    const row = rows[0];
    if (!row || (part === "poster" && row.kind !== "video"))
      throw new NotFoundException("Media is unavailable.");
    const data = await this.storage.get(
      `dish-media/${row.tenant_id}/${row.outlet_id}/${id}/${part}`,
    );
    return {
      data,
      type:
        part === "display" && row.kind === "video" ? "video/mp4" : "image/webp",
    };
  }
}
