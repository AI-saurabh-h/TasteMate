import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { hashPassword } from "./password";
import {
  PublicationController,
  PublishedMenuController,
} from "../publication/publication.controller";
import { MediaStorage } from "../media/media-storage";
import { AvailabilityController } from "../availability/availability.controller";
import { AvailabilityService } from "../availability/availability.service";
import { AdminQrController, GuestQrController } from "../qr-menu/qr.controller";
import { QrService } from "../qr-menu/qr.service";
import { PublicationService } from "../publication/publication.service";
import { OutletSessionGuard } from "./outlet-session.guard";
import { CatalogueController } from "../catalogue/catalogue.controller";
import { IdentityController } from "./identity.controller";
import { IdentityStore } from "./identity.store";
import {
  changePriceOverride,
  emptyDraft,
  type CatalogueDraft,
} from "../catalogue/draft";
import {
  CatalogueDraftConflict,
  CatalogueDraftStore,
} from "../catalogue/draft-store";
import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { withTenantScope, type TenantScope } from "./tenant-transaction";

const connectionString = process.env.PHASE03_TEST_DATABASE_URL;
const integration = connectionString ? describe : describe.skip;

integration("transaction-scoped PostgreSQL isolation", () => {
  const role = `phase03_${randomBytes(8).toString("hex")}`;
  const password = randomBytes(24).toString("hex");
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const outletA = randomUUID();
  const siblingA = randomUUID();
  const outletB = randomUUID();
  const ownerA = randomUUID();
  const ownerB = randomUUID();
  const managerA = randomUUID();
  let admin: Pool;
  let runtime: Pool;
  let runtimeConnectionString: string;
  let roleCreated = false;

  beforeAll(async () => {
    if (!connectionString) throw new Error("Use a disposable test database.");
    admin = new Pool({ connectionString });
    // Both interpolated values are generated from hexadecimal bytes above.
    await admin.query(
      `CREATE ROLE ${role} LOGIN PASSWORD '${password}' NOBYPASSRLS IN ROLE tastemate_runtime`,
    );
    roleCreated = true;
    const runtimeUrl = new URL(connectionString);
    runtimeUrl.username = role;
    runtimeUrl.password = password;
    runtimeConnectionString = runtimeUrl.href;
    runtime = new Pool({ connectionString: runtimeConnectionString, max: 1 });

    await admin.query(
      "INSERT INTO identity.tenants (id, name) VALUES ($1, 'A'), ($2, 'B')",
      [tenantA, tenantB],
    );
    await admin.query(
      `INSERT INTO identity.outlets (id, tenant_id, name)
       VALUES ($1, $2, 'A1'), ($3, $2, 'A2'), ($4, $5, 'B1')`,
      [outletA, tenantA, siblingA, outletB, tenantB],
    );
    await admin.query(
      `INSERT INTO identity.principals (id, issuer, subject)
       VALUES ($1, 'fixture', $1::uuid::text), ($2, 'fixture', $2::uuid::text),
              ($3, 'fixture', $3::uuid::text)`,
      [ownerA, ownerB, managerA],
    );
    await admin.query(
      "INSERT INTO identity.tenant_owners (tenant_id, principal_id) VALUES ($1, $2), ($3, $4)",
      [tenantA, ownerA, tenantB, ownerB],
    );
    await admin.query(
      `INSERT INTO identity.outlet_grants (tenant_id, outlet_id, principal_id, role)
       VALUES ($1, $2, $3, 'manager')`,
      [tenantA, outletA, managerA],
    );
  });

  afterAll(async () => {
    await runtime?.end();
    if (!admin) return;
    try {
      await admin.query(
        "DELETE FROM identity.worker_jobs WHERE principal_id = $1",
        [managerA],
      );
      await admin.query(
        `DELETE FROM identity.admin_sessions
         WHERE admin_id IN (SELECT id FROM identity.outlet_admins WHERE tenant_id = ANY($1::uuid[]))`,
        [[tenantA, tenantB]],
      );
      await admin.query(
        "DELETE FROM identity.outlet_admins WHERE tenant_id = ANY($1::uuid[])",
        [[tenantA, tenantB]],
      );
      for (const table of [
        "dish_availability",
        "menu_qr",
        "current_menu_versions",
        "menu_publication_outbox",
        "menu_versions",
        "menu_locales",
      ]) {
        await admin.query(
          `DELETE FROM catalogue.${table} WHERE tenant_id = ANY($1::uuid[])`,
          [[tenantA, tenantB]],
        );
      }
      await admin.query(
        "DELETE FROM catalogue.dish_media WHERE tenant_id = ANY($1::uuid[])",
        [[tenantA, tenantB]],
      );
      await admin.query(
        "DELETE FROM catalogue.drafts WHERE tenant_id = ANY($1::uuid[])",
        [[tenantA, tenantB]],
      );
      await admin.query(
        "DELETE FROM identity.outlet_grants WHERE principal_id = $1",
        [managerA],
      );
      await admin.query(
        "DELETE FROM identity.tenant_owners WHERE principal_id = ANY($1::uuid[])",
        [[ownerA, ownerB]],
      );
      await admin.query(
        "DELETE FROM identity.principals WHERE id = ANY($1::uuid[])",
        [[ownerA, ownerB, managerA]],
      );
      await admin.query(
        "DELETE FROM identity.outlets WHERE id = ANY($1::uuid[])",
        [[outletA, siblingA, outletB]],
      );
      await admin.query(
        "DELETE FROM identity.tenants WHERE id = ANY($1::uuid[])",
        [[tenantA, tenantB]],
      );
    } finally {
      try {
        if (roleCreated) await admin.query(`DROP ROLE ${role}`);
      } finally {
        await admin.end();
      }
    }
  });

  async function visibleOutlets(scope: TenantScope) {
    return withTenantScope(runtime, scope, async (client) => {
      const backend = await client.query<{ pid: number }>(
        "SELECT pg_backend_pid() AS pid",
      );
      const outlets = await client.query<{ id: string }>(
        "SELECT id FROM identity.outlets ORDER BY name",
      );
      return {
        pid: backend.rows[0].pid,
        ids: outlets.rows.map(({ id }) => id),
      };
    });
  }

  it("does not leak context when one backend is reused across tenants or after rollback", async () => {
    const first = await visibleOutlets({
      principalId: ownerA,
      tenantId: tenantA,
    });
    const second = await visibleOutlets({
      principalId: ownerB,
      tenantId: tenantB,
    });
    expect(first.ids).toEqual([outletA, siblingA]);
    expect(second).toEqual({ pid: first.pid, ids: [outletB] });
    expect(
      (await runtime.query("SELECT id FROM identity.outlets")).rows,
    ).toEqual([]);

    await expect(
      withTenantScope(
        runtime,
        { principalId: ownerA, tenantId: tenantA },
        async () => {
          throw new Error("abort fixture");
        },
      ),
    ).rejects.toThrow("abort fixture");
    const result = await runtime.query(
      "SELECT pg_backend_pid() AS pid, (SELECT count(*)::int FROM identity.outlets) AS count",
    );
    expect(result.rows).toEqual([{ pid: first.pid, count: 0 }]);
  });

  it("rejects mismatched tenant or outlet scope and requires a staff outlet grant", async () => {
    expect(
      (await visibleOutlets({ principalId: ownerA, tenantId: tenantB })).ids,
    ).toEqual([]);
    expect(
      (
        await visibleOutlets({
          principalId: ownerA,
          tenantId: tenantA,
          outletId: outletB,
        })
      ).ids,
    ).toEqual([]);
    expect(
      (await visibleOutlets({ principalId: managerA, tenantId: tenantA })).ids,
    ).toEqual([]);
    expect(
      (
        await visibleOutlets({
          principalId: managerA,
          tenantId: tenantA,
          outletId: siblingA,
        })
      ).ids,
    ).toEqual([]);
    expect(
      (
        await visibleOutlets({
          principalId: managerA,
          tenantId: tenantA,
          outletId: outletA,
        })
      ).ids,
    ).toEqual([outletA]);
  });

  it("denies identity mapping reads and membership writes to the runtime login", async () => {
    await expect(
      runtime.query("SELECT id FROM identity.principals"),
    ).rejects.toMatchObject({
      code: "42501",
    });
    await expect(
      runtime.query("UPDATE identity.outlet_grants SET role = 'manager'"),
    ).rejects.toMatchObject({
      code: "42501",
    });
  });

  it("keeps draft and approved media scoped to the assigned outlet", async () => {
    const photo = randomUUID();
    const clip = randomUUID();
    await admin.query(
      `INSERT INTO catalogue.dish_media
        (id, tenant_id, outlet_id, dish_id, kind, alt_text, approved)
       VALUES ($1, $2, $3, 'rice', 'photo', 'A bowl of rice', false),
              ($4, $2, $5, 'rice', 'video', 'A bowl of rice', true)`,
      [photo, tenantA, outletA, clip, siblingA],
    );
    const visible = (scope: TenantScope) =>
      withTenantScope(runtime, scope, (client) =>
        client.query("SELECT id FROM catalogue.dish_media ORDER BY id"),
      );
    expect(
      (
        await visible({
          principalId: managerA,
          tenantId: tenantA,
          outletId: outletA,
        })
      ).rows,
    ).toEqual([{ id: photo }]);
    expect(
      (
        await visible({
          principalId: managerA,
          tenantId: tenantA,
          outletId: siblingA,
        })
      ).rows,
    ).toEqual([]);
    expect(
      (
        await visible({
          principalId: ownerB,
          tenantId: tenantB,
          outletId: outletB,
        })
      ).rows,
    ).toEqual([]);
  });

  it("keeps the assigned outlet override and inherits the new master price elsewhere", async () => {
    const store = new CatalogueDraftStore(runtime);
    const masterScope = { principalId: ownerA, tenantId: tenantA };
    const outletScope = {
      principalId: managerA,
      tenantId: tenantA,
      outletId: outletA,
    };
    const siblingScope = { ...masterScope, outletId: siblingA };
    const independentScope = {
      principalId: ownerB,
      tenantId: tenantB,
      outletId: outletB,
    };
    const master: CatalogueDraft = {
      categories: [{ id: "mains", name: "Mains" }],
      dishes: [
        {
          id: "rice",
          name: "Rice",
          categoryId: "mains",
          variants: [{ id: "regular", name: "Regular", pricePaise: 10000 }],
          addOns: [{ id: "extra", name: "Side", pricePaise: 2000 }],
        },
      ],
      priceOverrides: {},
    };

    const first = await store.save(masterScope, master, 0);
    await expect(
      store.approveMaster(outletScope, first.revision),
    ).rejects.toBeInstanceOf(CatalogueDraftConflict);
    expect(
      (await store.approveMaster(masterScope, first.revision))
        .approved_revision,
    ).toBe(1);

    await store.save(independentScope, master, 0);
    const override = changePriceOverride(emptyDraft(), master, "regular", 9500);
    await store.save(outletScope, override, 0);
    await expect(
      store.save({ ...outletScope, outletId: siblingA }, emptyDraft(), 0),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      store.save({ ...outletScope, principalId: ownerB }, emptyDraft(), 1),
    ).rejects.toBeInstanceOf(CatalogueDraftConflict);

    master.dishes[0].variants[0].pricePaise = 12000;
    const updated = await store.save(masterScope, master, 1);
    expect(updated.id).toBe(first.id);
    expect(updated.approved_revision).toBe(1);
    await expect(store.save(masterScope, master, 1)).rejects.toBeInstanceOf(
      CatalogueDraftConflict,
    );

    const outletDraft = emptyDraft();
    outletDraft.dishes.push({
      id: "local-rice",
      name: "Outlet rice",
      categoryId: "mains",
      variants: [{ id: "local-regular", name: "Regular", pricePaise: 10000 }],
      addOns: [],
    });
    await store.save(
      outletScope,
      { ...outletDraft, priceOverrides: override.priceOverrides },
      1,
    );
    await expect(
      store.save(masterScope, emptyDraft(), updated.revision),
    ).rejects.toThrow("Each dish needs a category");
    expect((await store.preview(siblingScope)).masterRevision).toBe(2);

    const variant = async (scope: TenantScope) =>
      (await store.preview(scope)).dishes[0].variants[0];
    expect(await variant(outletScope)).toMatchObject({
      pricePaise: 9500,
      priceSource: "outlet-override",
    });
    expect(await variant(siblingScope)).toMatchObject({
      pricePaise: 12000,
      priceSource: "master",
    });
    expect(await variant(independentScope)).toMatchObject({
      pricePaise: 10000,
      priceSource: "outlet-local",
    });

    await store.save(
      outletScope,
      changePriceOverride(override, master, "regular", null),
      2,
    );
    expect(await variant(outletScope)).toMatchObject({
      pricePaise: 12000,
      priceSource: "master",
    });
  });

  it("refuses a superuser connection for the identity API", async () => {
    const override = jest.replaceProperty(process, "env", {
      ...process.env,
      DATABASE_RUNTIME_URL: connectionString,
    });
    const store = new IdentityStore();
    override.restore();
    try {
      await expect(store.resolveSession("fixture")).rejects.toMatchObject({
        status: 503,
      });
    } finally {
      await store.onModuleDestroy();
    }
  });

  it("signs in one password admin per outlet and rechecks session scope", async () => {
    const override = jest.replaceProperty(process, "env", {
      ...process.env,
      DATABASE_RUNTIME_URL: runtimeConnectionString,
    });
    const store = new IdentityStore();
    override.restore();

    const username = `outlet-${randomBytes(8).toString("hex")}`;
    const loginPassword = randomBytes(24).toString("hex");
    const hash = await hashPassword(loginPassword);
    const { rows } = await admin.query<{ id: string }>(
      `INSERT INTO identity.outlet_admins (tenant_id, outlet_id, principal_id, username, password_hash)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [tenantA, outletA, managerA, username, hash],
    );
    const accountId = rows[0].id;
    await expect(
      admin.query(
        `INSERT INTO identity.outlet_admins (tenant_id, outlet_id, principal_id, username, password_hash)
       VALUES ($1, $2, $3, $4, $5)`,
        [tenantA, outletA, ownerA, `${username}-duplicate`, hash],
      ),
    ).rejects.toMatchObject({ code: "23505" });

    @Module({
      controllers: [
        IdentityController,
        CatalogueController,
        PublicationController,
        PublishedMenuController,
        AdminQrController,
        GuestQrController,
        AvailabilityController,
      ],
      providers: [
        { provide: IdentityStore, useValue: store },
        PublicationService,
        AvailabilityService,
        QrService,
        MediaStorage,
        OutletSessionGuard,
      ],
    })
    class TestIdentityModule {}

    const app = await NestFactory.create(TestIdentityModule, { logger: false });
    try {
      await app.listen(0, "127.0.0.1");
      const base = `${await app.getUrl()}/v1/identity`;
      const login = (password: string, user = username) =>
        fetch(`${base}/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: user, password }),
        });
      const scope = (token: string, suffix = "") =>
        fetch(`${base}/scope${suffix}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
      const getToken = async () => {
        const response = await login(loginPassword, username.toUpperCase());
        expect(response.status).toBe(200);
        expect(response.headers.get("cache-control")).toBe("no-store");
        const { token, expiresIn } = (await response.json()) as {
          token: string;
          expiresIn: number;
        };
        expect(expiresIn).toBe(28800);
        return token;
      };

      expect((await login("wrong-password")).status).toBe(401);
      expect((await login(loginPassword, "unknown-outlet")).status).toBe(401);
      const token = await getToken();
      expect(await (await scope(token)).json()).toEqual({
        tenantId: tenantA,
        outletId: outletA,
        outletName: "A1",
      });
      const catalogue = `${await app.getUrl()}/v1/catalogue/outlet-draft`;
      const draftResponse = await fetch(catalogue, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(draftResponse.status).toBe(200);
      expect(draftResponse.headers.get("cache-control")).toBe("no-store");
      const snapshot = await draftResponse.json();
      const update = {
        outletRevision: snapshot.outletRevision,
        masterRevision: snapshot.masterRevision,
        draft: {
          categories: [{ id: "desserts", name: "Desserts" }],
          dishes: [
            {
              id: "pudding",
              name: "Pudding",
              categoryId: "desserts",
              variants: [{ id: "small", name: "Small", pricePaise: 10000 }],
              addOns: [{ id: "topping", name: "Topping", pricePaise: 900 }],
              profile: {
                ingredients: "Milk, rice",
                sweetness: 1,
                heat: "na",
                umami: 10,
              },
            },
          ],
          priceOverrides: {},
        },
      };
      const saveDraft = (input: unknown) =>
        fetch(catalogue, {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(input),
        });
      expect((await fetch(catalogue)).status).toBe(401);
      expect((await saveDraft({ ...update, outletId: outletB })).status).toBe(
        400,
      );
      expect((await saveDraft({ ...update, masterRevision: 1 })).status).toBe(
        409,
      );
      expect(
        (
          await saveDraft({
            ...update,
            draft: { ...update.draft, priceOverrides: { regular: 9000 } },
          })
        ).status,
      ).toBe(400);
      for (const sweetness of [0, 11, 2.5]) {
        expect(
          (
            await saveDraft({
              ...update,
              draft: {
                ...update.draft,
                dishes: update.draft.dishes.map((dish) => ({
                  ...dish,
                  profile: { ...dish.profile, sweetness },
                })),
              },
            })
          ).status,
        ).toBe(400);
      }
      const saved = await saveDraft(update);
      expect(saved.status).toBe(200);
      expect(await saved.json()).toEqual({
        outletRevision: snapshot.outletRevision + 1,
      });
      expect((await saveDraft(update)).status).toBe(409);
      const reloaded = await fetch(catalogue, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(snapshot.dishes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: "rice",
            variants: [
              expect.objectContaining({
                priceSource: "outlet-local",
                pricePaise: 12000,
              }),
            ],
          }),
        ]),
      );
      expect(await reloaded.json()).toMatchObject({
        draft: update.draft,
        dishes: [expect.objectContaining({ id: "pudding" })],
      });
      const getReview = () =>
        fetch(`${catalogue}/review`, {
          headers: { Authorization: `Bearer ${token}` },
        });
      const approve = (outletRevision: number) =>
        fetch(`${catalogue}/review`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ outletRevision }),
        });
      const incompleteRevision = snapshot.outletRevision + 1;
      expect((await fetch(`${catalogue}/review`)).status).toBe(401);
      expect(await (await getReview()).json()).toMatchObject({
        approved: false,
        readyToPublish: false,
        blockers: [expect.stringContaining("allergen declaration")],
        preview: [],
      });
      expect((await approve(incompleteRevision)).status).toBe(400);
      const publication = `${await app.getUrl()}/v1/menu-publication`;
      const guestMenu = async (language = "mr") =>
        fetch(`${await app.getUrl()}/v1/public/menu?locale=${language}`);
      const publishRequest = (path: string, body: unknown, method = "POST") =>
        fetch(publication + path, {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
        });
      const qrApi = `${await app.getUrl()}/v1/menu-qr`;
      const qrGuest = `${await app.getUrl()}/v1/public/qr`;
      const issueQr = (currentCode: string | null) =>
        fetch(qrApi, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ currentCode }),
        });
      expect((await fetch(qrApi)).status).toBe(401);
      expect((await fetch(`${qrGuest}/unknown`)).status).toBe(404);
      const qrIssued = await issueQr(null);
      expect(qrIssued.status).toBe(200);
      const { code } = (await qrIssued.json()) as { code: string };
      expect(code).toMatch(/^[A-Za-z0-9_-]{16}$/);
      expect(await (await fetch(`${qrGuest}/${code}`)).json()).toEqual({
        restaurantName: "A1",
        menu: null,
      });
      expect((await issueQr(null)).status).toBe(409);
      expect((await guestMenu()).status).toBe(404);
      expect(
        (
          await publishRequest("", {
            currentVersion: 0,
            draftRevision: incompleteRevision,
            approvedLocales: [],
          })
        ).status,
      ).toBe(400);

      const [dish] = update.draft.dishes;
      const completed = {
        ...update,
        outletRevision: incompleteRevision,
        draft: {
          ...update.draft,
          dishes: [
            {
              ...dish,
              profile: {
                ...dish.profile,
                diet: "egg",
                calories: 120,
                servingSize: "100",
                servingUnit: "g",
                allergens: "Milk, egg",
                source: "Internal kitchen reference",
              },
            },
          ],
        },
      };
      expect((await saveDraft(completed)).status).toBe(200);
      const completeRevision = incompleteRevision + 1;
      expect(await (await getReview()).json()).toMatchObject({
        readyToPublish: false,
        blockers: [],
        preview: [],
      });
      expect((await approve(incompleteRevision)).status).toBe(409);
      const approved = await approve(completeRevision);
      expect(approved.status).toBe(200);
      expect(await approved.json()).toEqual({
        outletRevision: completeRevision,
        approved: true,
        readyToPublish: true,
        blockers: [],
        preview: [
          {
            id: "pudding",
            name: "Pudding",
            pricePaise: 10000,
            profile: {
              ingredients: "Milk, rice",
              sweetness: 1,
              umami: 10,
              menuMark: "non-veg",
              containsEgg: true,
              calories: 120,
              servingSize: "100",
              servingUnit: "g",
              allergens: "Milk, egg",
            },
          },
        ],
      });
      const publishedPhoto = randomUUID();
      const draftClip = randomUUID();
      await admin.query(
        `INSERT INTO catalogue.dish_media (id, tenant_id, outlet_id, dish_id, kind, alt_text, approved)
         VALUES ($1, $2, $3, 'pudding', 'photo', 'Pudding photo', true),
                ($4, $2, $3, 'pudding', 'video', 'Draft clip', false)`,
        [publishedPhoto, tenantA, outletA, draftClip],
      );
      const translation = {
        locale: "mr",
        draftRevision: completeRevision,
        revision: 0,
      };
      const marathi = "तांदळाची खीर";
      const names = [{ dishId: "pudding", name: marathi }];
      expect(
        (await publishRequest("/locale", { ...translation, names }, "PUT"))
          .status,
      ).toBe(200);
      expect(
        (
          await publishRequest("", {
            currentVersion: 0,
            draftRevision: completeRevision,
            approvedLocales: [],
          })
        ).status,
      ).toBe(200);
      expect(await (await guestMenu()).json()).toMatchObject({
        version: 1,
        dishes: [{ name: "Pudding", pricePaise: 10000 }],
      });
      expect((await (await guestMenu()).json()).media).toEqual([
        {
          id: publishedPhoto,
          dishId: "pudding",
          kind: "photo",
          altText: "Pudding photo",
        },
      ]);
      await admin.query("DELETE FROM catalogue.dish_media WHERE id = $1", [
        publishedPhoto,
      ]);
      expect((await (await guestMenu()).json()).media).toEqual([]);
      const localeRevision = { ...translation, revision: 1 };
      expect(
        (await publishRequest("/locale/approve", localeRevision)).status,
      ).toBe(200);
      expect(
        (
          await publishRequest("", {
            currentVersion: 1,
            draftRevision: completeRevision,
            approvedLocales: [],
          })
        ).status,
      ).toBe(409);
      expect(
        (
          await publishRequest("", {
            currentVersion: 1,
            draftRevision: completeRevision,
            approvedLocales: [localeRevision],
          })
        ).status,
      ).toBe(200);
      expect(await (await guestMenu()).json()).toMatchObject({
        version: 2,
        locale: "mr",
        dishes: [{ name: marathi }],
      });
      expect(await (await guestMenu("hi")).json()).toMatchObject({
        version: 2,
        dishes: [{ name: "Pudding" }],
      });
      expect(
        (await publishRequest("/restore", { currentVersion: 1, version: 1 }))
          .status,
      ).toBe(409);
      expect(
        (await saveDraft({ ...completed, outletRevision: completeRevision }))
          .status,
      ).toBe(200);
      expect(await (await getReview()).json()).toMatchObject({
        approved: false,
        readyToPublish: false,
        preview: [],
      });

      expect(
        (
          await publishRequest("", {
            currentVersion: 2,
            draftRevision: completeRevision,
            approvedLocales: [localeRevision],
          })
        ).status,
      ).toBe(409);
      expect(await (await guestMenu()).json()).toMatchObject({
        version: 2,
        dishes: [{ name: marathi }],
      });
      const rollback = await publishRequest("/restore", {
        currentVersion: 2,
        version: 1,
      });
      expect(rollback.status).toBe(200);
      expect(await rollback.json()).toMatchObject({
        version: 3,
        restoredFrom: 1,
        draftRevision: completeRevision,
      });
      expect(await (await guestMenu()).json()).toMatchObject({
        version: 3,
        dishes: [{ name: "Pudding" }],
      });
      expect(
        (
          await admin.query(
            "SELECT version FROM catalogue.menu_publication_outbox WHERE outlet_id = $1 ORDER BY version",
            [outletA],
          )
        ).rows,
      ).toEqual([{ version: 1 }, { version: 2 }, { version: 3 }]);
      const guestSnapshot = await (
        await fetch(`${qrGuest}/${code}?locale=mr`)
      ).json();
      expect(guestSnapshot).toMatchObject({
        restaurantName: "A1",
        menu: {
          version: 3,
          dishes: [{ name: "Pudding" }],
        },
      });
      expect(
        (await fetch(`${qrGuest}/${code}/media/${draftClip}/display`)).status,
      ).toBe(404);
      expect(
        (await fetch(`${qrGuest}/${code}/media/${publishedPhoto}/display`))
          .status,
      ).toBe(404);
      const replaced = await issueQr(code);
      expect(replaced.status).toBe(200);
      const { code: replacement } = (await replaced.json()) as { code: string };
      expect(replacement).not.toBe(code);
      expect((await fetch(`${qrGuest}/${code}`)).status).toBe(404);
      expect((await fetch(`${qrGuest}/${replacement}`)).status).toBe(200);
      await expect(
        withTenantScope(
          runtime,
          { principalId: managerA, tenantId: tenantA, outletId: outletA },
          (client) =>
            client.query(
              "UPDATE catalogue.menu_versions SET snapshot = '{}'::jsonb",
            ),
        ),
      ).rejects.toMatchObject({ code: "42501" });
      const stockUrl = `${await app.getUrl()}/v1/menu-availability`;
      const qrStock = `${qrGuest}/${replacement}/availability`;
      const readStock = async () => (await fetch(qrStock)).json();
      const setStock = (data: object, id = "pudding") =>
        fetch(`${stockUrl}/${id}`, {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(data),
        });
      const today = {
        revision: 0,
        stock: "today",
        serviceFrom: null,
        serviceTo: null,
      };
      expect((await fetch(stockUrl)).status).toBe(401);
      expect(await readStock()).toMatchObject({
        version: 3,
        dishes: [{ dishId: "pudding", status: "available" }],
      });
      expect((await setStock(today, "unknown")).status).toBe(404);
      expect((await setStock({ ...today, serviceFrom: "10:00" })).status).toBe(
        400,
      );
      const updates = await Promise.all([setStock(today), setStock(today)]);
      expect(updates.map(({ status }) => status).sort()).toEqual([200, 409]);
      expect(await readStock()).toMatchObject({
        version: 3,
        dishes: [{ status: "sold_out" }],
      });
      expect((await (await guestMenu()).json()).availability).toMatchObject({
        dishes: [{ status: "sold_out" }],
      });
      expect((await fetch(`${qrGuest}/${code}/availability`)).status).toBe(404);
      const expiredStock = await admin.query(
        `UPDATE catalogue.dish_availability SET sold_out_until = now() - interval '1 second'
         WHERE outlet_id = $1 AND (sold_out_until AT TIME ZONE 'Asia/Kolkata')::time = '00:00'`,
        [outletA],
      );
      expect(expiredStock.rowCount).toBe(1);
      expect(await readStock()).toMatchObject({
        version: 3,
        dishes: [{ status: "available" }],
      });
      expect(
        (await setStock({ ...today, revision: 1, stock: "persistent" })).status,
      ).toBe(200);
      expect(await readStock()).toMatchObject({
        dishes: [{ status: "sold_out" }],
      });
      expect(
        (await setStock({ ...today, revision: 2, stock: "available" })).status,
      ).toBe(200);
      expect(await readStock()).toMatchObject({
        dishes: [{ status: "available" }],
      });

      const serviceHours = await admin.query(
        `SELECT catalogue.dish_service_status('available', NULL, '22:00', '04:00', stamp) AS status
         FROM unnest(ARRAY['2026-12-11T16:30Z', '2026-12-11T21:30Z', '2026-12-11T22:30Z']::timestamptz[]) AS stamp`,
      );
      expect(serviceHours.rows.map(({ status }) => status)).toEqual([
        "available",
        "available",
        "outside_hours",
      ]);
      const other = await new CatalogueDraftStore(runtime).preview({
        tenantId: tenantB,
        principalId: ownerB,
        outletId: outletB,
      });
      expect(other.dishes.map(({ id }) => id)).not.toContain("pudding");

      // A caller cannot select another restaurant by substituting query parameters.
      expect(
        await (await scope(token, `?outletId=${outletB}`)).json(),
      ).toMatchObject({ outletId: outletA });
      expect((await scope("invalid")).status).toBe(401);
      expect(
        (
          await fetch(`${base}/logout`, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` },
          })
        ).status,
      ).toBe(204);
      expect((await scope(token)).status).toBe(401);
      expect((await saveDraft(update)).status).toBe(401);

      const expired = await getToken();
      await admin.query(
        "UPDATE identity.admin_sessions SET expires_at = now() WHERE admin_id = $1",
        [accountId],
      );
      expect((await scope(expired)).status).toBe(401);

      for (let attempt = 0; attempt < 5; attempt++) {
        expect((await login("wrong-password")).status).toBe(401);
      }
      expect((await login(loginPassword)).status).toBe(401);
      await admin.query(
        "UPDATE identity.outlet_admins SET locked_until = now() WHERE id = $1",
        [accountId],
      );

      const revoked = await getToken();
      try {
        await admin.query(
          "UPDATE identity.outlet_grants SET role = 'staff' WHERE principal_id = $1",
          [managerA],
        );
        expect((await scope(revoked)).status).toBe(401);
        expect((await login(loginPassword)).status).toBe(401);
      } finally {
        await admin.query(
          "UPDATE identity.outlet_grants SET role = 'manager' WHERE principal_id = $1",
          [managerA],
        );
      }
    } finally {
      await app.close();
    }
  }, 15000);

  it("rechecks grants after a role downgrade and revocation", async () => {
    const scope = {
      principalId: managerA,
      tenantId: tenantA,
      outletId: outletA,
    };
    const readRoles = () =>
      withTenantScope(runtime, scope, async (client) => {
        const result = await client.query<{ role: string }>(
          "SELECT role FROM identity.outlet_grants",
        );
        return result.rows.map(({ role }) => role);
      });

    const workerRole = `${role}_worker`;
    await admin.query(
      `CREATE ROLE ${workerRole} LOGIN PASSWORD '${password}' NOBYPASSRLS IN ROLE tastemate_worker`,
    );
    const workerUrl = new URL(runtimeConnectionString);
    workerUrl.username = workerRole;
    const worker = new Pool({ connectionString: workerUrl.href });
    const job = randomUUID();
    try {
      await withTenantScope(runtime, scope, (client) =>
        client.query(
          "INSERT INTO identity.worker_jobs (id, tenant_id, outlet_id, principal_id) VALUES ($1, $2, $3, $4)",
          [job, tenantA, outletA, managerA],
        ),
      );
      await withTenantScope(runtime, scope, (client) =>
        client.query(
          "INSERT INTO catalogue.menu_imports (id, tenant_id, outlet_id, checksum, format, source) VALUES ($1, $2, $3, 'fixture', 'csv', $4)",
          [job, tenantA, outletA, Buffer.from("name,price\nTea,20")],
        ),
      );
      const hidden = await withTenantScope(
        runtime,
        { principalId: ownerB, tenantId: tenantB, outletId: outletB },
        (client) =>
          client.query("SELECT id FROM catalogue.menu_imports WHERE id = $1", [
            job,
          ]),
      );
      expect(hidden.rows).toEqual([]);
      const claim = randomUUID();
      const claimImport = (tenantId: string) =>
        worker.query(
          "SELECT format FROM identity.claim_menu_import($1, $2, $3)",
          [job, tenantId, claim],
        );
      expect((await claimImport(tenantB)).rows).toEqual([]);
      expect((await claimImport(tenantA)).rows).toEqual([{ format: "csv" }]);
      expect((await claimImport(tenantA)).rows).toEqual([]);
      await expect(
        worker.query("SELECT source FROM catalogue.menu_imports"),
      ).rejects.toMatchObject({ code: "42501" });
      const authorize = (tenantId: string) =>
        worker.query(
          "SELECT tenant_id, outlet_id FROM identity.authorize_worker_job($1, $2)",
          [job, tenantId],
        );
      expect((await authorize(tenantA)).rows).toEqual([
        { tenant_id: tenantA, outlet_id: outletA },
      ]);
      expect((await authorize(tenantB)).rows).toEqual([]);
      await expect(
        worker.query("SELECT id FROM identity.worker_jobs"),
      ).rejects.toMatchObject({
        code: "42501",
      });

      expect(await readRoles()).toEqual(["manager"]);
      await admin.query(
        "UPDATE identity.outlet_grants SET role = 'staff' WHERE principal_id = $1",
        [managerA],
      );
      expect(await readRoles()).toEqual(["staff"]);
      await worker.query(
        "SELECT identity.finish_menu_import($1, $2, $3, $4, false)",
        [job, tenantA, claim, { rows: [] }],
      );
      expect(
        (
          await admin.query(
            "SELECT state FROM catalogue.menu_imports WHERE id = $1",
            [job],
          )
        ).rows,
      ).toEqual([{ state: "processing" }]);
      // Simulate redelivery of the same job after the original manager loses access.
      expect((await authorize(tenantA)).rows).toEqual([]);
      await admin.query(
        "DELETE FROM identity.outlet_grants WHERE principal_id = $1",
        [managerA],
      );
      expect((await visibleOutlets(scope)).ids).toEqual([]);
    } finally {
      await worker.end();
      await admin.query(`DROP ROLE ${workerRole}`);
    }
  });
});
