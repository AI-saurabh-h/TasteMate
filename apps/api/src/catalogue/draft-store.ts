import type { Pool, PoolClient } from "pg";
import {
  applyTenantScope,
  withTenantScope,
  type TenantScope,
} from "../identity/tenant-transaction";
import {
  CatalogueInputError,
  emptyDraft,
  previewCatalogue,
  type CatalogueDraft,
} from "./draft";

interface DraftRow {
  id: string;
  revision: number;
  approved_revision: number | null;
  contents: CatalogueDraft;
}

const selectDraft = `
  SELECT id, revision, approved_revision, contents
  FROM catalogue.drafts
  WHERE tenant_id = $1 AND outlet_id IS NOT DISTINCT FROM $2::uuid
`;

async function findDraft(
  client: PoolClient,
  tenantId: string,
  outletId: string | null,
) {
  const result = await client.query<DraftRow>(selectDraft, [
    tenantId,
    outletId,
  ]);
  return result.rows[0];
}

export class CatalogueDraftConflict extends Error {
  constructor() {
    super(
      "The draft changed or is outside your edit scope. Reload before saving.",
    );
  }
}

/** The caller supplies scope derived from a verified staff identity. */
export class CatalogueDraftStore {
  constructor(private readonly pool: Pool) {}

  preview(scope: TenantScope) {
    return withTenantScope(this.pool, scope, async (client) => {
      const { rows } = await client.query<
        DraftRow & { outlet_id: string | null }
      >(
        `SELECT id, revision, approved_revision, contents, outlet_id
         FROM catalogue.drafts WHERE tenant_id = $1 AND (outlet_id IS NULL OR outlet_id = $2)`,
        [scope.tenantId, scope.outletId ?? null],
      );
      const master = rows.find((row) => row.outlet_id === null);
      const outlet = rows.find((row) => row.outlet_id === scope.outletId);
      return {
        masterRevision: master?.revision ?? 0,
        outletRevision: outlet?.revision ?? 0,
        draft: outlet?.contents ?? emptyDraft(),
        master: master?.contents ?? emptyDraft(),
        ...previewCatalogue(
          master?.contents ?? emptyDraft(),
          outlet?.contents ?? emptyDraft(),
        ),
      };
    });
  }

  save(
    scope: TenantScope,
    contents: CatalogueDraft,
    expectedRevision: number,
    expectedMasterRevision?: number,
  ) {
    return withTenantScope(this.pool, scope, async (client) => {
      // Serialize saves across a chain so validation sees the final counterpart draft.
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [scope.tenantId],
      );
      const outletId = scope.outletId ?? null;
      if (outletId) {
        const master = await findDraft(client, scope.tenantId, null);
        if (
          expectedMasterRevision !== undefined &&
          expectedMasterRevision !== (master?.revision ?? 0)
        ) {
          throw new CatalogueDraftConflict();
        }
        const masterContents = master?.contents ?? emptyDraft();
        previewCatalogue(masterContents, contents);
        const inheritedIds = new Set(
          masterContents.dishes.flatMap((dish) =>
            [...dish.variants, ...dish.addOns].map(({ id }) => id),
          ),
        );
        const previous = await findDraft(client, scope.tenantId, outletId);
        for (const [id, price] of Object.entries(contents.priceOverrides)) {
          if (
            !inheritedIds.has(id) &&
            previous?.contents.priceOverrides[id] !== price
          ) {
            throw new CatalogueInputError(
              "Only inherited options can receive new price overrides.",
            );
          }
        }
      } else {
        previewCatalogue(contents, emptyDraft());
        const { rows: outlets } = await client.query<{ id: string }>(
          "SELECT id FROM identity.outlets WHERE tenant_id = $1",
          [scope.tenantId],
        );
        for (const { id } of outlets) {
          await applyTenantScope(client, { ...scope, outletId: id });
          const outlet = await findDraft(client, scope.tenantId, id);
          if (outlet) previewCatalogue(contents, outlet.contents);
        }
        await applyTenantScope(client, scope);
      }

      const result =
        expectedRevision === 0
          ? await client.query<DraftRow>(
              `INSERT INTO catalogue.drafts (tenant_id, outlet_id, contents)
             VALUES ($1, $2, $3) ON CONFLICT (tenant_id, outlet_id) DO NOTHING
             RETURNING id, revision, approved_revision, contents`,
              [scope.tenantId, outletId, contents],
            )
          : await client.query<DraftRow>(
              `UPDATE catalogue.drafts
             SET contents = $3, revision = revision + 1, updated_at = now()
             WHERE tenant_id = $1 AND outlet_id IS NOT DISTINCT FROM $2::uuid AND revision = $4
             RETURNING id, revision, approved_revision, contents`,
              [scope.tenantId, outletId, contents, expectedRevision],
            );
      if (!result.rows[0]) throw new CatalogueDraftConflict();
      return result.rows[0];
    });
  }

  approveMaster(scope: TenantScope, expectedRevision: number) {
    return withTenantScope(this.pool, scope, async (client) => {
      const result = await client.query<DraftRow>(
        `UPDATE catalogue.drafts SET approved_revision = revision, updated_at = now()
         WHERE tenant_id = $1 AND outlet_id IS NULL AND revision = $2
         RETURNING id, revision, approved_revision, contents`,
        [scope.tenantId, expectedRevision],
      );
      if (!result.rows[0]) throw new CatalogueDraftConflict();
      return result.rows[0];
    });
  }
}
