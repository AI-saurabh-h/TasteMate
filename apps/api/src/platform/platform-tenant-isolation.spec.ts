import { NestFactory } from "@nestjs/core";
import type { INestApplication } from "@nestjs/common";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { join } from "node:path";
import { Pool } from "pg";
import { AppModule } from "../app.module";
import { GuestSessionStore } from "../guest-chat/session.store";
import { kolkataClock } from "../voice/voice-config";
import type { PlatformConsole } from "./platform.dto";

const integrationUrl = process.env.PHASE03_TEST_DATABASE_URL;
const integration = integrationUrl ? describe : describe.skip;

integration("platform console and restaurant isolation", () => {
  const suffix = randomBytes(6).toString("hex");
  const database = `saas3_${suffix}`;
  const platformRole = `saas3_platform_${suffix}`;
  const runtimeRole = `saas3_outlet_${suffix}`;
  const password = randomBytes(20).toString("hex");
  const operatorLogin = "taste-operator";
  const workload = randomBytes(20).toString("hex");
  let cluster: Pool;
  let owner: Pool;
  let runtime: Pool;
  let platform: Pool;
  let app: INestApplication;
  let origin: string;
  let created = false;
  let restoreEnv: (() => void) | undefined;

  beforeAll(async () => {
    const url = new URL(integrationUrl!);
    cluster = new Pool({ connectionString: url.href });
    await cluster.query(`CREATE DATABASE ${database}`);
    created = true;
    url.pathname = `/${database}`;
    owner = new Pool({ connectionString: url.href });
    const command = (script: string, args: string[] = [], input?: string) =>
      execFileSync(
        process.execPath,
        [join(__dirname, "../../scripts", script), ...args],
        {
          env: { ...process.env, DATABASE_MIGRATION_URL: url.href },
          input,
        },
      );
    command("migrate.mjs");
    command("create-platform-operator.mjs", [operatorLogin], `${password}\n`);
    const loginUrl = async (role: string, group: string) => {
      // The roles and password are generated from hexadecimal fixture values.
      await owner.query(
        `CREATE ROLE ${role} LOGIN PASSWORD '${password}' NOBYPASSRLS IN ROLE ${group}`,
      );
      const value = new URL(url);
      value.username = role;
      value.password = password;
      return value.href;
    };
    const platformUrl = await loginUrl(
      platformRole,
      "tastemate_platform_runtime",
    );
    const runtimeUrl = await loginUrl(runtimeRole, "tastemate_runtime");
    runtime = new Pool({ connectionString: runtimeUrl });
    platform = new Pool({ connectionString: platformUrl });
    const environment = jest.replaceProperty(process, "env", {
      ...process.env,
      DATABASE_PLATFORM_URL: platformUrl,
      DATABASE_RUNTIME_URL: runtimeUrl,
      GUEST_REDIS_URL:
        process.env.GUEST_REDIS_TEST_URL ?? "redis://127.0.0.1:6379/15",
      RECOMMENDATION_WORKLOAD_TOKEN: workload,
      PILOT_BILLING_ENFORCED: "false",
    });
    restoreEnv = () => environment.restore();
    app = await NestFactory.create(AppModule, { logger: false });
    await app.listen(0, "127.0.0.1");
    origin = await app.getUrl();
  }, 20_000);

  afterAll(async () => {
    restoreEnv?.();
    await app?.close();
    await runtime?.end();
    await platform?.end();
    let readerRoles: string[] = [];
    if (owner) {
      try {
        if (
          (
            await owner.query(
              "SELECT to_regclass('platform.tenant_schemas') AS registry",
            )
          ).rows[0].registry
        )
          readerRoles = (
            await owner.query<{ reader_role: string }>(
              "SELECT reader_role FROM platform.tenant_schemas",
            )
          ).rows.map(({ reader_role }) => reader_role);
      } finally {
        await owner.end();
      }
    }
    if (cluster) {
      try {
        if (created) await cluster.query(`DROP DATABASE ${database}`);
        await cluster.query(
          `DROP ROLE IF EXISTS ${[platformRole, runtimeRole, ...readerRoles].join(", ")}`,
        );
      } finally {
        await cluster.end();
      }
    }
  }, 15_000);

  const call = (path: string, method = "GET", token?: string, input?: object) =>
    fetch(`${origin}/v1${path}`, {
      method,
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(input && { "Content-Type": "application/json" }),
      },
      body: input ? JSON.stringify(input) : undefined,
    });
  async function json<T>(
    response: Promise<Response>,
    status = 200,
  ): Promise<T> {
    const received = await response;
    expect(received.status).toBe(status);
    return received.json();
  }

  it("audits onboarding, plan changes and reversible AI suspension without crossing restaurant boundaries", async () => {
    expect((await call("/platform")).status).toBe(401);
    expect(
      (
        await call("/platform/login", "POST", undefined, {
          username: operatorLogin,
          password: "incorrect",
        })
      ).status,
    ).toBe(401);
    const { token: operator } = await json<{ token: string }>(
      call("/platform/login", "POST", undefined, {
        username: operatorLogin,
        password,
      }),
    );

    const fixtures = [
      {
        name: "Saffron Café",
        username: "saffron-manager",
        code: randomBytes(12).toString("base64url"),
        billedMs: 6000,
      },
      {
        name: "Copper Hotel",
        username: "copper-manager",
        code: randomBytes(12).toString("base64url"),
        billedMs: 12000,
      },
    ];
    const provisioned = [];
    for (const fixture of fixtures) {
      const { id } = await json<{ id: string }>(
        call("/platform/restaurants", "POST", operator, {
          name: fixture.name,
          username: fixture.username,
          password,
        }),
        201,
      );
      const { token } = await json<{ token: string }>(
        call("/identity/login", "POST", undefined, {
          username: fixture.username,
          password,
        }),
      );
      const { tenantId } = await json<{ tenantId: string }>(
        call("/identity/scope", "GET", token),
      );
      await owner.query(
        `INSERT INTO catalogue.menu_versions (tenant_id,outlet_id,version,draft_revision,labelling_required,snapshot)
         VALUES ($1,$2,1,1,false,'{"dishes":[],"media":[],"locales":[]}')`,
        [tenantId, id],
      );
      await owner.query(
        "INSERT INTO catalogue.menu_publication_outbox (tenant_id,outlet_id,version) VALUES ($1,$2,1)",
        [tenantId, id],
      );
      await owner.query(
        "INSERT INTO catalogue.menu_qr (tenant_id,outlet_id,code,restaurant_name) VALUES ($1,$2,$3,$4)",
        [tenantId, id, fixture.code, fixture.name],
      );
      await owner.query(
        `INSERT INTO voice.usage (tenant_id,outlet_id,lease_id,connection_id,allowance_month,reserved_ms,billed_ms,event_id,settled_at)
         VALUES ($1,$2,$3,$4,$5,15000,$6,$7,now())`,
        [
          tenantId,
          id,
          randomUUID(),
          randomUUID(),
          kolkataClock(Date.now()).month,
          fixture.billedMs,
          randomUUID(),
        ],
      );
      provisioned.push({ ...fixture, id, token, tenantId });
    }
    const [cafe, hotel] = provisioned;
    expect(
      (
        await call("/platform/plans", "POST", cafe.token, {
          name: "Wrong role",
        })
      ).status,
    ).toBe(401);
    expect((await call("/platform", "GET", cafe.token)).status).toBe(401);
    expect((await call("/identity/scope", "GET", operator)).status).toBe(401);
    expect((await call("/pilot-billing", "GET", operator)).status).toBe(401);
    expect(
      (
        await call("/platform/restaurants", "POST", operator, {
          name: "Duplicate manager fixture",
          username: cafe.username,
          password,
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await owner.query(
          "SELECT id FROM identity.tenants WHERE name = 'Duplicate manager fixture'",
        )
      ).rowCount,
    ).toBe(0);
    await expect(
      platform.query("SELECT * FROM catalogue.drafts"),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      runtime.query("SELECT * FROM platform.audit"),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      runtime.query("SELECT platform.create_plan($1, $2)", ["x", "Forbidden"]),
    ).rejects.toMatchObject({ code: "42501" });
    const {
      rows: [storage],
    } = await owner.query(
      "SELECT schema_name, storage_ready FROM platform.tenant_schemas WHERE tenant_id = $1",
      [cafe.tenantId],
    );
    expect(storage).toMatchObject({
      schema_name: `restaurant_${cafe.tenantId.replaceAll("-", "")}`,
      storage_ready: true,
    });

    const { id: small } = await json<{ id: string }>(
      call("/platform/plans", "POST", operator, { name: "Café plan" }),
      201,
    );
    const { id: large } = await json<{ id: string }>(
      call("/platform/plans", "POST", operator, { name: "Hotel plan" }),
      201,
    );
    const subscribe = (
      outlet: string,
      planId: string,
      aiPaused: boolean,
      revision: number,
    ) =>
      call(`/platform/restaurants/${outlet}/subscription`, "PUT", operator, {
        planId,
        aiPaused,
        revision,
      });
    expect(await json(subscribe(cafe.id, small, false, 0))).toEqual({
      revision: 1,
    });
    expect(await json(subscribe(hotel.id, large, false, 0))).toEqual({
      revision: 1,
    });
    expect(await json(subscribe(cafe.id, large, true, 1))).toEqual({
      revision: 2,
    });
    expect((await subscribe(cafe.id, small, false, 1)).status).toBe(409);
    expect(await json(subscribe(cafe.id, large, true, 2))).toEqual({
      revision: 2,
    });

    expect(
      await json(
        call(`/pilot-billing?outletId=${hotel.id}`, "GET", cafe.token),
      ),
    ).toMatchObject({
      planName: "Hotel plan",
      aiPaused: true,
      usedMs: cafe.billedMs,
    });
    expect(
      await json(call("/pilot-billing", "GET", hotel.token)),
    ).toMatchObject({
      planName: "Hotel plan",
      aiPaused: false,
      usedMs: hotel.billedMs,
    });
    expect(await json(call(`/public/qr/${cafe.code}`))).toMatchObject({
      restaurantName: cafe.name,
      serviceMode: "browse_only",
      menu: { version: 1 },
    });
    expect(await json(call(`/public/qr/${hotel.code}`))).toMatchObject({
      menu: { version: 1 },
    });
    expect(
      (
        await call(`/guest/sessions/${cafe.code}`, "POST", undefined, {
          locale: "en",
          notice: "v1",
          consent: false,
        })
      ).status,
    ).toBe(403);

    const consoleData = await json<PlatformConsole>(
      call("/platform", "GET", operator),
    );
    expect(consoleData.restaurants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: cafe.id,
          planId: large,
          aiPaused: true,
          voiceUsedMs: cafe.billedMs,
        }),
        expect.objectContaining({
          id: hotel.id,
          planId: large,
          aiPaused: false,
          voiceUsedMs: hotel.billedMs,
        }),
      ]),
    );
    expect(consoleData.audit).toHaveLength(7);
    expect(consoleData.audit).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          username: operatorLogin,
          action: "subscription_changed",
          restaurantName: cafe.name,
          details: expect.objectContaining({
            previousPlan: "Café plan",
            planName: "Hotel plan",
            aiPaused: true,
          }),
        }),
      ]),
    );
    expect(JSON.stringify(consoleData)).not.toContain(password);
    expect(await json(subscribe(cafe.id, large, false, 2))).toEqual({
      revision: 3,
    });
    expect(await json(call(`/public/qr/${cafe.code}`))).not.toHaveProperty(
      "serviceMode",
    );

    const capped = await json<{ id: string }>(
      call("/platform/plans", "POST", operator, {
        name: "Meter test",
        monthlyTokenLimit: 10,
      }),
      201,
    );
    expect(await json(subscribe(cafe.id, capped.id, false, 3))).toEqual({
      revision: 4,
    });
    await owner.query(
      "INSERT INTO billing.ai_token_wallets (tenant_id, month, text_tokens) VALUES ($1, (billing.ai_token_month() - interval '1 month')::date, 1000)",
      [cafe.tenantId],
    );
    const sessions = app.get(GuestSessionStore);
    const text = (await sessions.open(cafe.code, "en", false))!.token;
    const voice = (await sessions.open(cafe.code, "en", false))!.token;
    const textTurn = (await sessions.begin(cafe.code, text)).turn!;
    const voiceTurn = (await sessions.begin(cafe.code, voice, randomUUID()))
      .turn!;
    const meter = (
      action: "reserve" | "settle",
      session: string,
      input: object,
      secret = workload,
    ) =>
      fetch(`${origin}/internal/ai-tokens/${action}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-recommendation-token": secret,
          "x-guest-session": session,
        },
        body: JSON.stringify(input),
      });
    const textHold = {
      qrCode: cafe.code,
      turnId: textTurn,
      attemptId: randomUUID(),
      provider: "gemini",
      tokens: 7,
    };
    const voiceHold = {
      qrCode: cafe.code,
      turnId: voiceTurn,
      attemptId: randomUUID(),
      provider: "openai",
      tokens: 7,
    };
    expect(
      (await meter("reserve", text, textHold, "unauthorized")).status,
    ).toBe(404);
    expect(
      (await meter("reserve", voice, { ...voiceHold, qrCode: hotel.code }))
        .status,
    ).toBe(404);
    const holds = await Promise.all([
      meter("reserve", text, textHold),
      meter("reserve", voice, voiceHold),
    ]);
    expect(holds.map(({ status }) => status).sort()).toEqual([204, 429]);
    const [winner, winnerSession] = holds[0].ok
      ? [textHold, text]
      : [voiceHold, voice];
    const [next, nextSession] = holds[0].ok
      ? [voiceHold, voice]
      : [textHold, text];
    expect((await meter("reserve", winnerSession, winner)).status).toBe(409);
    const receipt = {
      turnId: winner.turnId,
      attemptId: winner.attemptId,
      tokens: 4,
    };
    expect((await meter("settle", nextSession, receipt)).status).toBe(409);
    expect((await meter("settle", winnerSession, receipt)).status).toBe(204);
    expect((await meter("settle", winnerSession, receipt)).status).toBe(204);
    expect(
      (await meter("settle", winnerSession, { ...receipt, tokens: 5 })).status,
    ).toBe(409);
    expect(
      (await meter("reserve", nextSession, { ...next, tokens: 6 })).status,
    ).toBe(204);
    expect(await json(call(`/public/qr/${cafe.code}`))).toMatchObject({
      serviceMode: "browse_only",
      menu: { version: 1 },
    });
    // Settlement remains possible after a guest turn is cancelled.
    await sessions.abandon(cafe.code, nextSession, next.turnId);
    expect(
      (
        await meter("settle", nextSession, {
          turnId: next.turnId,
          attemptId: next.attemptId,
          tokens: null,
        })
      ).status,
    ).toBe(204);
    expect(await json(call("/pilot-billing", "GET", cafe.token))).toMatchObject(
      {
        tokenUsage: {
          limit: 10,
          reservedTokens: 0,
          estimatedTokens: 6,
          textTokens: winnerSession === text ? 4 : 6,
          voiceTokens: winnerSession === voice ? 4 : 6,
        },
      },
    );
    expect(
      await json(call("/pilot-billing", "GET", hotel.token)),
    ).toMatchObject({
      tokenUsage: {
        limit: 100000,
        reservedTokens: 0,
        textTokens: 0,
        voiceTokens: 0,
      },
    });
    expect(await json(call(`/public/qr/${hotel.code}`))).not.toHaveProperty(
      "serviceMode",
    );
    expect((await call(`/public/qr/${cafe.code}/availability`)).status).toBe(
      200,
    );
    expect((await call("/platform/logout", "POST", operator)).status).toBe(204);
    expect((await call("/platform", "GET", operator)).status).toBe(401);
  }, 20_000);
});
