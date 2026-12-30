import type { AvailabilityOverlay } from "../availability/availability.dto";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Pool, PoolClient } from "pg";
import type { DishDraft } from "../catalogue/draft";
import { reviewMenu } from "../catalogue/menu-review";
import type { OutletScope } from "../identity/outlet-session.guard";
import { withTenantScope } from "../identity/tenant-transaction";
import type {
  Locale,
  LocaleDraft,
  LocaleStatus,
  MenuVersion,
  PublishedMenu,
  PublishMenu,
  RestoreMenu,
  SaveLocale,
} from "./publication.dto";

export type Snapshot = Omit<PublishedMenu, "version" | "locale"> & {
  locales: LocaleStatus[];
};

interface VersionRow {
  version: number;
  draft_revision: number;
  restored_from: number | null;
  created_at: Date;
  labelling_required: boolean;
  snapshot: Snapshot;
}

interface LocaleRow {
  locale: Locale;
  draft_revision: number;
  revision: number;
  approved: boolean;
  names: LocaleStatus["names"];
}

function versionInfo(row: VersionRow): MenuVersion {
  return {
    version: row.version,
    draftRevision: row.draft_revision,
    restoredFrom: row.restored_from,
    publishedAt: row.created_at.toISOString(),
  };
}

function localeInfo(row: LocaleRow): LocaleStatus {
  return {
    locale: row.locale,
    draftRevision: row.draft_revision,
    revision: row.revision,
    approved: row.approved,
    names: row.names,
  };
}

function scopeValues(scope: OutletScope) {
  return [scope.tenantId, scope.outletId];
}

async function lockPublication(client: PoolClient, scope: OutletScope) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
    `publication/${scope.outletId}`,
  ]);
}

async function currentVersion(client: PoolClient, scope: OutletScope) {
  const { rows } = await client.query<{ version: number }>(
    "SELECT version FROM catalogue.current_menu_versions WHERE tenant_id = $1 AND outlet_id = $2",
    scopeValues(scope),
  );
  return rows[0]?.version ?? 0;
}

async function draftForReview(
  client: PoolClient,
  scope: OutletScope,
  revision: number,
) {
  const { rows } = await client.query<{
    revision: number;
    contents: {
      standalone?: boolean;
      approvedRestaurantRevision?: number;
      dishes: DishDraft[];
    };
  }>(
    "SELECT revision, contents FROM catalogue.drafts WHERE tenant_id = $1 AND outlet_id = $2 FOR SHARE",
    scopeValues(scope),
  );
  const row = rows[0];
  if (!row?.contents.standalone || row.revision !== revision)
    throw new ConflictException(
      "The menu draft changed. Reload and review it again.",
    );
  return row.contents;
}

async function getLocales(
  client: PoolClient,
  scope: OutletScope,
  revision: number,
) {
  const { rows } = await client.query<LocaleRow>(
    `SELECT locale, draft_revision, revision, approved, names FROM catalogue.menu_locales
     WHERE tenant_id = $1 AND outlet_id = $2 AND draft_revision = $3 ORDER BY locale`,
    [...scopeValues(scope), revision],
  );
  return rows.map(localeInfo);
}

async function insertVersion(
  client: PoolClient,
  scope: OutletScope,
  version: number,
  revision: number,
  snapshot: Snapshot,
  labellingRequired: boolean,
  restoredFrom: number | null,
) {
  const params = [...scopeValues(scope), version];
  const { rows } = await client.query<VersionRow>(
    `INSERT INTO catalogue.menu_versions (tenant_id, outlet_id, version, draft_revision, snapshot, labelling_required, restored_from)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [...params, revision, snapshot, labellingRequired, restoredFrom],
  );
  await client.query(
    "INSERT INTO catalogue.menu_publication_outbox (tenant_id, outlet_id, version) VALUES ($1, $2, $3)",
    params,
  );
  return versionInfo(rows[0]);
}

@Injectable()
export class PublicationService {
  status(pool: Pool, scope: OutletScope) {
    return withTenantScope(pool, scope, async (client) => {
      const { rows } = await client.query<VersionRow>(
        `SELECT version, draft_revision, restored_from, created_at FROM catalogue.menu_versions
         WHERE tenant_id = $1 AND outlet_id = $2 ORDER BY version DESC`,
        scopeValues(scope),
      );
      const { rows: drafts } = await client.query<{ revision: number }>(
        "SELECT revision FROM catalogue.drafts WHERE tenant_id = $1 AND outlet_id = $2",
        scopeValues(scope),
      );
      return {
        draftRevision: drafts[0]?.revision ?? 0,
        currentVersion: await currentVersion(client, scope),
        history: rows.map(versionInfo),
        locales: await getLocales(client, scope, drafts[0]?.revision ?? 0),
      };
    });
  }

  saveLocale(pool: Pool, scope: OutletScope, input: SaveLocale) {
    return withTenantScope(pool, scope, async (client) => {
      await lockPublication(client, scope);
      const draft = await draftForReview(client, scope, input.draftRevision);
      const current = (
        await getLocales(client, scope, input.draftRevision)
      ).find((entry) => entry.locale === input.locale);
      if ((current?.revision ?? 0) !== input.revision)
        throw new ConflictException(
          "The translation changed. Reload and review it again.",
        );
      const ids = new Set(draft.dishes.map(({ id }) => id));
      const seen = new Set<string>();
      const names = input.names.map(({ dishId, name }) => {
        if (!ids.has(dishId) || seen.has(dishId))
          throw new BadRequestException(
            "Each translation must belong to a unique dish in this draft.",
          );
        seen.add(dishId);
        return { dishId, name: name.trim() };
      });
      const { rows } = await client.query<LocaleRow>(
        `INSERT INTO catalogue.menu_locales (tenant_id, outlet_id, draft_revision, locale, revision, names)
         VALUES ($1, $2, $3, $4, 1, $5)
         ON CONFLICT (tenant_id, outlet_id, draft_revision, locale) DO UPDATE
         SET revision = menu_locales.revision + 1, names = EXCLUDED.names, approved = false
         RETURNING *`,
        [
          ...scopeValues(scope),
          input.draftRevision,
          input.locale,
          JSON.stringify(names),
        ],
      );
      return localeInfo(rows[0]);
    });
  }

  approveLocale(pool: Pool, scope: OutletScope, input: LocaleDraft) {
    return withTenantScope(pool, scope, async (client) => {
      await lockPublication(client, scope);
      await draftForReview(client, scope, input.draftRevision);
      const { rows } = await client.query<LocaleRow>(
        `UPDATE catalogue.menu_locales SET approved = true
         WHERE tenant_id = $1 AND outlet_id = $2 AND draft_revision = $3 AND locale = $4 AND revision = $5
           AND jsonb_array_length(names) > 0
         RETURNING *`,
        [
          ...scopeValues(scope),
          input.draftRevision,
          input.locale,
          input.revision,
        ],
      );
      if (!rows[0])
        throw new ConflictException(
          "Save the translation before approving it, and check for newer edits.",
        );
      return localeInfo(rows[0]);
    });
  }

  publish(pool: Pool, scope: OutletScope, input: PublishMenu) {
    return withTenantScope(pool, scope, async (client) => {
      await lockPublication(client, scope);
      const current = await currentVersion(client, scope);
      if (current !== input.currentVersion)
        throw new ConflictException(
          "A newer menu is live. Reload before publishing.",
        );
      const draft = await draftForReview(client, scope, input.draftRevision);
      const labellingRequired = process.env.MENU_LABELLING_REQUIRED !== "false";
      const review = reviewMenu(
        draft.dishes,
        input.draftRevision,
        draft.approvedRestaurantRevision === input.draftRevision,
        labellingRequired,
      );
      if (!review.readyToPublish)
        throw new BadRequestException(
          review.blockers.join(" ") ||
            "Approve this menu draft before publishing.",
        );

      const approved = (
        await getLocales(client, scope, input.draftRevision)
      ).filter((entry) => entry.approved);
      if (
        approved.length !== input.approvedLocales.length ||
        approved.some(
          (entry) =>
            !input.approvedLocales.some(
              (expected) =>
                expected.locale === entry.locale &&
                expected.revision === entry.revision &&
                expected.draftRevision === entry.draftRevision,
            ),
        )
      )
        throw new ConflictException(
          "Approved translations changed. Reload the publication preview.",
        );

      const { rows: media } = await client.query<Snapshot["media"][number]>(
        `SELECT id, dish_id AS "dishId", kind, alt_text AS "altText" FROM catalogue.dish_media
         WHERE tenant_id = $1 AND outlet_id = $2 AND approved AND dish_id = ANY($3::text[])
         ORDER BY dish_id, kind FOR SHARE`,
        [...scopeValues(scope), review.preview.map(({ id }) => id)],
      );
      return insertVersion(
        client,
        scope,
        current + 1,
        input.draftRevision,
        { dishes: review.preview, locales: approved, media },
        labellingRequired,
        null,
      );
    });
  }

  restore(pool: Pool, scope: OutletScope, input: RestoreMenu) {
    return withTenantScope(pool, scope, async (client) => {
      await lockPublication(client, scope);
      const current = await currentVersion(client, scope);
      if (input.currentVersion !== current || input.version >= current)
        throw new ConflictException(
          "Choose an earlier version from the current publication history.",
        );
      const { rows } = await client.query<VersionRow>(
        "SELECT * FROM catalogue.menu_versions WHERE tenant_id = $1 AND outlet_id = $2 AND version = $3",
        [...scopeValues(scope), input.version],
      );
      const version = rows[0];
      if (!version) throw new NotFoundException("Menu version is unavailable.");
      if (
        process.env.MENU_LABELLING_REQUIRED !== "false" &&
        !version.labelling_required
      )
        throw new BadRequestException(
          "That version was published without the current labelling requirements.",
        );
      return insertVersion(
        client,
        scope,
        current + 1,
        version.draft_revision,
        version.snapshot,
        version.labelling_required,
        input.version,
      );
    });
  }

  publishedForOutlet(pool: Pool, scope: OutletScope, locale?: Locale) {
    return withTenantScope(pool, scope, async (client) => {
      const { rows } = await client.query<{
        version: number;
        snapshot: Snapshot;
        availability: AvailabilityOverlay | null;
      }>(
        `SELECT version, snapshot, catalogue.availability_for_outlet($1, $2, version) AS availability
         FROM catalogue.menu_for_outlet($1, $2)`,
        scopeValues(scope),
      );
      const menu = rows[0];
      if (!menu) throw new NotFoundException("No menu has been published.");
      return presentPublishedMenu(menu, locale);
    });
  }

  async publicMenu(pool: Pool, locale?: Locale): Promise<PublishedMenu> {
    const { rows } = await pool.query<{
      version: number;
      snapshot: Snapshot;
      availability: AvailabilityOverlay | null;
    }>(
      "SELECT version, snapshot, catalogue.current_guest_availability(version) AS availability FROM catalogue.current_guest_menu()",
    );
    const menu = rows[0];
    if (!menu) throw new NotFoundException("No menu has been published.");
    return presentPublishedMenu(menu, locale);
  }
}

export function presentPublishedMenu(
  menu: {
    version: number;
    snapshot: Snapshot;
    availability?: AvailabilityOverlay | null;
  },
  locale?: Locale,
): PublishedMenu {
  const translation = menu.snapshot.locales.find(
    (entry) => entry.locale === locale,
  );
  const names = new Map(
    translation?.names.map(({ dishId, name }) => [dishId, name]),
  );
  return {
    version: menu.version,
    ...(menu.availability && { availability: menu.availability }),
    ...(translation && { locale: translation.locale }),
    dishes: menu.snapshot.dishes.map((dish) => ({
      ...dish,
      name: names.get(dish.id) ?? dish.name,
      // Guests can write in a language other than the one they opened.
      ...(menu.snapshot.locales.length && {
        names: {
          en: dish.name,
          ...Object.fromEntries(
            menu.snapshot.locales.flatMap((entry) => {
              const name = entry.names.find(({ dishId }) => dishId === dish.id);
              return name ? [[entry.locale, name.name]] : [];
            }),
          ),
        },
      }),
    })),
    media: menu.snapshot.media,
  };
}
