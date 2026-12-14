import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { CatalogueDraftStore } from "../catalogue/draft-store";
import {
  type TenantScope,
  withTenantScope,
} from "../identity/tenant-transaction";
import { type MediaKind, MediaProcessor } from "./media-processing";
import { type MediaPart, MediaStorage } from "./media-storage";

export type MediaScope = TenantScope & { outletId: string };
interface MediaRow {
  id: string;
  dish_id: string;
  kind: MediaKind;
  alt_text: string;
  approved: boolean;
}

function key(scope: MediaScope, id: string) {
  return `dish-media/${scope.tenantId}/${scope.outletId}/${id}`;
}

function toAsset({ id, dish_id, kind, alt_text, approved }: MediaRow) {
  return { id, dishId: dish_id, kind, altText: alt_text, approved };
}

@Injectable()
export class MediaService {
  constructor(
    private readonly storage: MediaStorage,
    private readonly processor: MediaProcessor,
  ) {}

  async list(pool: Pool, scope: MediaScope) {
    const { draft } = await new CatalogueDraftStore(pool).readRestaurant(scope);
    const dishIds = draft.dishes.map(({ id }) => id);
    return withTenantScope(pool, scope, async (client) => {
      const { rows } = await client.query<MediaRow>(
        `SELECT id, dish_id, kind, alt_text, approved FROM catalogue.dish_media
         WHERE tenant_id = $1 AND outlet_id = $2 AND dish_id = ANY($3::text[])
         ORDER BY dish_id, kind`,
        [scope.tenantId, scope.outletId, dishIds],
      );
      return rows.map(toAsset);
    });
  }

  private async requireDish(pool: Pool, scope: MediaScope, dishId: string) {
    const { draft } = await new CatalogueDraftStore(pool).readRestaurant(scope);
    if (!draft.dishes.some(({ id }) => id === dishId))
      throw new NotFoundException("Dish is unavailable.");
  }

  async upload(
    pool: Pool,
    scope: MediaScope,
    dishId: string,
    altText: string,
    file: Buffer,
  ) {
    await this.requireDish(pool, scope, dishId);
    this.storage.assertConfigured();
    const processed = await this.processor.render(file);
    const { kind } = processed;
    const id = randomUUID();
    const prefix = key(scope, id);
    const mediaType = kind === "photo" ? "image/webp" : "video/mp4";
    let oldId: string | undefined;
    let result: MediaRow;
    try {
      await this.storage.put(
        `${prefix}/original`,
        file,
        "application/octet-stream",
      );
      await this.storage.put(
        `${prefix}/display`,
        processed.rendition,
        mediaType,
      );
      if (processed.poster)
        await this.storage.put(
          `${prefix}/poster`,
          processed.poster,
          "image/webp",
        );
      await this.requireDish(pool, scope, dishId);
      result = await withTenantScope(pool, scope, async (client) => {
        const params = [scope.tenantId, scope.outletId, dishId, kind];
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
          [params.join("/")],
        );
        const existing = await client.query<{ id: string }>(
          "SELECT id FROM catalogue.dish_media WHERE tenant_id = $1 AND outlet_id = $2 AND dish_id = $3 AND kind = $4",
          params,
        );
        oldId = existing.rows[0]?.id;
        const saved = await client.query<MediaRow>(
          `INSERT INTO catalogue.dish_media (tenant_id, outlet_id, dish_id, kind, id, alt_text)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (tenant_id, outlet_id, dish_id, kind) DO UPDATE
           SET id = EXCLUDED.id, alt_text = EXCLUDED.alt_text, approved = false, created_at = now()
           RETURNING id, dish_id, kind, alt_text, approved`,
          [...params, id, altText],
        );
        return saved.rows[0];
      });
    } catch (error) {
      // Check whether a lost database connection left the commit outcome unknown.
      const assets = await this.list(pool, scope).catch(() => undefined);
      if (assets && !assets.some((asset) => asset.id === id))
        await this.storage.remove(prefix);
      throw error;
    }
    if (oldId) await this.storage.remove(key(scope, oldId));
    return toAsset(result);
  }

  async approve(pool: Pool, scope: MediaScope, id: string) {
    const asset = await this.find(pool, scope, id);
    return withTenantScope(pool, scope, async (client) => {
      const { rows } = await client.query<MediaRow>(
        `UPDATE catalogue.dish_media SET approved = true WHERE tenant_id = $1 AND outlet_id = $2 AND id = $3
         RETURNING id, dish_id, kind, alt_text, approved`,
        [scope.tenantId, scope.outletId, asset.id],
      );
      if (!rows[0])
        throw new ConflictException("Media changed. Reload the page.");
      return toAsset(rows[0]);
    });
  }

  async remove(pool: Pool, scope: MediaScope, id: string) {
    const deleted = await withTenantScope(pool, scope, (client) =>
      client.query(
        "DELETE FROM catalogue.dish_media WHERE tenant_id = $1 AND outlet_id = $2 AND id = $3",
        [scope.tenantId, scope.outletId, id],
      ),
    );
    if (!deleted.rowCount) throw new NotFoundException("Media is unavailable.");
    await this.storage.remove(key(scope, id));
  }

  async find(pool: Pool, scope: MediaScope, id: string) {
    const asset = (await this.list(pool, scope)).find(
      (candidate) => candidate.id === id,
    );
    if (!asset) throw new NotFoundException("Media is unavailable.");
    return asset;
  }

  async rendition(
    pool: Pool,
    scope: MediaScope,
    id: string,
    part: Exclude<MediaPart, "original">,
    approvedOnly: boolean,
  ) {
    const asset = await this.find(pool, scope, id);
    if (
      (approvedOnly && !asset.approved) ||
      (part === "poster" && asset.kind !== "video")
    )
      throw new NotFoundException("Media is unavailable.");
    const data = await this.storage.get(`${key(scope, id)}/${part}`);
    return {
      data,
      type:
        part === "display" && asset.kind === "video"
          ? "video/mp4"
          : "image/webp",
    };
  }
}
