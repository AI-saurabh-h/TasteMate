import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createClient } from "redis";
import { GuestSessionStore, guestKeys } from "../guest-chat/session.store";
import { leaseMs, passMs } from "./voice-config";
import { VoiceLeaseStore } from "./voice-lease.store";
import type { VoiceClaims } from "./voice-tokens";

const url = process.env.GUEST_REDIS_TEST_URL;
const integration = url ? describe : describe.skip;

integration("Atomic voice leases in Redis", () => {
  const outletId = randomUUID();
  const code = randomBytes(12).toString("base64url");
  const inspector = createClient({ url });
  const cleanup = new Set<string>();
  let store: VoiceLeaseStore;
  let guests: GuestSessionStore;
  let env: { restore(): void } | undefined;

  beforeAll(async () => {
    env = jest.replaceProperty(process, "env", {
      ...process.env,
      GUEST_REDIS_URL: url,
      VOICE_PLAN_CONCURRENT: "2",
    });
    await inspector.connect();
    store = new VoiceLeaseStore();
    guests = new GuestSessionStore();
  });

  afterAll(async () => {
    store?.onModuleDestroy();
    guests?.onModuleDestroy();
    if (inspector.isOpen) {
      for await (const batch of inspector.scanIterator({
        MATCH: `tastemate:voice:${outletId}:*`,
      }))
        for (const key of batch) cleanup.add(key);
      if (cleanup.size) await inspector.del([...cleanup]);
      await inspector.quit();
    }
    env?.restore();
  });

  async function start() {
    const session = await guests.open(code, "en", false);
    if (!session) throw new Error("Could not create test guest session.");
    const now = Date.now();
    const digest = createHash("sha256").update(session.token).digest("hex");
    const pass: VoiceClaims = {
      audience: "voice-pass",
      id: randomUUID(),
      tenantId: randomUUID(),
      outletId,
      code,
      browser: randomUUID(),
      session: digest,
      network: "shared-wifi",
      revision: 1,
      platformRevision: 0,
      mode: "mock",
      expires: now + passMs,
      guestExpires: Date.parse(session.session.expiresAt),
    };
    const lease: VoiceClaims = {
      ...pass,
      audience: "voice-lease",
      expires: now + leaseMs,
    };
    const connection = randomUUID();
    for (const key of guestKeys(digest)) cleanup.add(key);
    cleanup.add(`tastemate:voice:browser:${pass.browser}`);
    cleanup.add(`tastemate:guest:starts:${code}`);
    return { pass, lease, now, connection, guestToken: session.token };
  }

  it("uses passes once and limits concurrent guests sharing the same Wi-Fi", async () => {
    const one = await start();
    const two = await start();
    const three = await start();
    const reserve = (fixture: typeof one) =>
      store.reserve(
        fixture.pass,
        fixture.lease,
        fixture.connection,
        20,
        fixture.now,
      );
    expect((await Promise.all([reserve(one), reserve(one)])).sort()).toEqual([
      "ok",
      "reused",
    ]);
    expect(await reserve(two)).toBe("ok");
    expect(await reserve(three)).toBe("capacity");
    expect(await store.change(one.lease, "close", one.connection)).toBe("ok");
    expect(await store.change(two.lease, "close", two.connection)).toBe("ok");
    const expired = await start();
    expired.pass.expires = Date.now() - 1;
    expect(await reserve(expired)).toBe("expired");
  });

  it("admits one reconnect, rejects previous connection writes, and stops with the guest session", async () => {
    const fixture = await start();
    const { pass, lease, connection, now, guestToken } = fixture;
    expect(await store.reserve(pass, lease, connection, 20, now)).toBe("ok");
    expect(await store.change(lease, "detach", connection)).toBe("ok");
    const resume = [randomUUID(), randomUUID()];
    const results = await Promise.all(
      resume.map((attempt) => store.change(lease, "resume", attempt)),
    );
    expect([...results].sort()).toEqual(["connection", "ok"]);
    const winner = resume[results.indexOf("ok")];
    expect(await store.change(lease, "heartbeat", connection)).toBe(
      "connection",
    );
    expect(await store.change(lease, "heartbeat", winner)).toBe("ok");
    await guests.close(code, guestToken);
    expect(await store.change(lease, "heartbeat", winner)).toBe("missing");
    expect(await store.change(lease, "close", winner)).toBe("ok");
  });

  it("honors the fixed lease deadline", async () => {
    const { pass, lease, connection, now } = await start();
    lease.expires = now + 150;
    expect(await store.reserve(pass, lease, connection, 20, now)).toBe("ok");
    await new Promise((resolve) => setTimeout(resolve, 180));
    expect(await store.change(lease, "heartbeat", connection)).toBe("missing");
  });
});
