import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createClient } from "redis";
import { GuestSessionStore, guestKeys } from "./session.store";

const redisUrl = process.env.GUEST_REDIS_TEST_URL;
const integration = redisUrl ? describe : describe.skip;

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

integration("Redis guest session lifecycle", () => {
  const code = randomBytes(12).toString("base64url");
  const otherCode = randomBytes(12).toString("base64url");
  const keys = [`tastemate:guest:starts:${code}`];
  const inspector = createClient({ url: redisUrl });
  let store: GuestSessionStore;

  beforeAll(async () => {
    await inspector.connect();
    const override = jest.replaceProperty(process, "env", {
      ...process.env,
      GUEST_REDIS_URL: redisUrl,
    });
    try {
      store = new GuestSessionStore();
    } finally {
      override.restore();
    }
  });

  afterAll(async () => {
    await store?.onModuleDestroy();
    try {
      await inspector.del(keys);
    } finally {
      if (inspector.isOpen) await inspector.quit();
    }
  });

  async function start(consent: boolean) {
    const session = await store.open(code, "mr", consent);
    if (!session) throw new Error("Test session could not be created.");
    const sessionKeys = guestKeys(digest(session.token));
    keys.push(...sessionKeys);
    return {
      ...session,
      sessionKey: sessionKeys[0],
      reviewKey: sessionKeys[1],
    };
  }

  async function begin(token: string) {
    const claim = await store.begin(code, token);
    if (claim.result !== "ok" || !claim.turn)
      throw new Error("Test turn could not be claimed.");
    return claim.turn;
  }

  it("keeps thread state isolated and expires it at the original timestamp", async () => {
    const one = await start(false);
    const two = await start(false);
    const initialExpiry = await inspector.pExpireTime(one.sessionKey);
    expect(initialExpiry - Date.now()).toBeGreaterThan(14_390_000);
    expect(initialExpiry - Date.now()).toBeLessThanOrEqual(14_400_000);
    expect(await store.read(otherCode, one.token)).toBeNull();
    expect((await store.begin(otherCode, one.token)).result).toBe("missing");
    expect(await store.read(code, "guessed")).toBeNull();
    expect(await inspector.hGet(one.sessionKey, "thread")).not.toEqual(
      await inspector.hGet(two.sessionKey, "thread"),
    );

    const turn = await begin(one.token);
    expect(await store.finish(code, two.token, turn)).toBe(false);
    expect(await store.finish(code, one.token, turn)).toBe(true);
    expect(await inspector.hGet(one.sessionKey, "checkpoint")).toBe(
      "menu_fallback",
    );
    expect(await inspector.hGet(two.sessionKey, "checkpoint")).toBeNull();
    expect(await inspector.pExpireTime(one.sessionKey)).toBe(initialExpiry);

    await inspector.pExpireAt(one.sessionKey, Date.now() - 1);
    expect(await store.read(code, one.token)).toBeNull();
    expect(await store.finish(code, one.token, turn)).toBe(false);
    expect(await inspector.exists([one.sessionKey, one.reviewKey])).toBe(0);
  });

  it("deletes a non-consenting session and pending writes when closed", async () => {
    const { token, sessionKey, reviewKey } = await start(false);
    expect(await store.finish(code, token, await begin(token))).toBe(true);
    expect(await inspector.exists(reviewKey)).toBe(0);
    const pending = await begin(token);
    expect(await inspector.hGet(sessionKey, "pending")).toBe(pending);
    expect(await store.close(otherCode, token)).toBe(false);
    expect(await store.close(code, token)).toBe(true);
    expect(await store.finish(code, token, pending)).toBe(false);
    expect(await inspector.exists([sessionKey, reviewKey])).toBe(0);
  });

  it("blocks stopped or replayed voice IDs without changing a newer turn", async () => {
    const { token, sessionKey, reviewKey } = await start(true);
    const first = randomUUID();
    const second = randomUUID();
    const last = randomUUID();
    for (const id of [first, second, last]) {
      const [, , key] = guestKeys(digest(token), id);
      keys.push(key);
    }
    await store.cancelVoice(code, token, first);
    expect((await store.begin(code, token, second)).result).toBe("ok");
    await store.cancelVoice(code, token, second);
    expect(
      await store.finish(
        code,
        token,
        second,
        "staff_handoff",
        { partySize: 2 },
        "voice",
      ),
    ).toBe(false);
    expect(await inspector.hGet(sessionKey, "preferences")).toBeNull();
    expect(await inspector.hGet(sessionKey, "kitchenOffered")).toBeNull();
    expect(await inspector.exists(reviewKey)).toBe(0);
    expect((await store.begin(code, token, first)).result).toBe("missing");
    expect((await store.begin(code, token, second)).result).toBe("missing");
    expect((await store.begin(code, token, last)).result).toBe("ok");
    await store.cancelVoice(code, token, first);
    expect(await store.turnLocale(code, token, last)).toBe("mr");
    expect(
      await store.finish(
        code,
        token,
        last,
        "recommendation",
        { partySize: 2 },
        "voice",
      ),
    ).toBe(true);
    expect((await store.begin(code, token, last)).result).toBe("missing");
    const text = await store.begin(code, token);
    expect(text.result).toBe("ok");
    expect(text.memory).toEqual({ partySize: 2 });
    if (!text.turn) throw new Error("Missing written turn ID");
    keys.push(guestKeys(digest(token), text.turn)[2]);
    await store.cancelVoice(code, token, text.turn);
    expect(await store.finish(code, token, text.turn)).toBe(true);
  });

  it("retains only a redacted record and deletes it with its separate receipt", async () => {
    const opted = await start(true);
    if (!opted.deletionToken)
      throw new Error("Missing review deletion receipt.");
    expect(
      await store.finish(code, opted.token, await begin(opted.token)),
    ).toBe(true);
    expect(await inspector.hGetAll(opted.reviewKey)).toEqual({
      code,
      reviewSecret: digest(opted.deletionToken.split(".")[1]),
      guest: "[redacted]",
      outcome: "menu_fallback",
    });
    const reviewExpiry =
      Date.parse(opted.session.expiresAt) + (14 * 24 - 4) * 60 * 60 * 1000;
    expect(await inspector.pExpireTime(opted.reviewKey)).toBe(reviewExpiry);
    expect(
      await store.finish(code, opted.token, await begin(opted.token)),
    ).toBe(true);
    expect(await inspector.pExpireTime(opted.reviewKey)).toBe(reviewExpiry);
    expect(await store.close(code, opted.token)).toBe(true);
    expect(await inspector.exists(opted.sessionKey)).toBe(0);
    expect(await inspector.exists(opted.reviewKey)).toBe(1);
    expect(await store.eraseReview(otherCode, opted.deletionToken)).toBe(false);
    expect(await store.eraseReview(code, opted.deletionToken)).toBe(true);
    expect(await inspector.exists(opted.reviewKey)).toBe(0);

    const withdrawn = await start(true);
    if (!withdrawn.deletionToken)
      throw new Error("Missing review deletion receipt.");
    const pending = await begin(withdrawn.token);
    expect(await store.eraseReview(code, withdrawn.deletionToken)).toBe(true);
    expect(await store.finish(code, withdrawn.token, pending)).toBe(true);
    expect(await inspector.exists(withdrawn.reviewKey)).toBe(0);
  });

  it("limits repeated turns without affecting another session", async () => {
    const first = await start(false);
    const second = await start(false);
    for (let count = 0; count < 6; count++) {
      const turn = await begin(first.token);
      expect((await store.begin(code, first.token)).result).toBe("pending");
      expect(await store.finish(code, first.token, turn)).toBe(true);
    }
    expect((await store.begin(code, first.token)).result).toBe("limited");
    expect(await begin(second.token)).toBeTruthy();
  });

  it("caps starts per QR and allows new starts when the window expires", async () => {
    const rateCode = randomBytes(12).toString("base64url");
    const rateKey = `tastemate:guest:starts:${rateCode}`;
    keys.push(rateKey, `tastemate:guest:starts:${otherCode}`);
    for (let count = 0; count < 75; count++) {
      const session = await store.open(rateCode, "en", false);
      if (!session) throw new Error(`Start ${count + 1} was throttled early.`);
      keys.push(...guestKeys(digest(session.token)));
    }
    expect(await store.open(rateCode, "en", false)).toBeNull();

    const independent = await store.open(otherCode, "en", false);
    if (independent) keys.push(...guestKeys(digest(independent.token)));
    expect(independent).not.toBeNull();

    await inspector.pExpireAt(rateKey, Date.now() - 1);
    const next = await store.open(rateCode, "en", false);
    if (next) keys.push(...guestKeys(digest(next.token)));
    expect(next).not.toBeNull();
  });

  it("shares only an opted-in generic handoff and clears shortlist and feedback on close", async () => {
    const { token, sessionKey } = await start(false);
    const items = [
      { dishId: "rice", quantity: 2, savedPricePaise: 12_550, extras: [] },
    ];
    const expires = await inspector.pExpireTime(sessionKey);
    expect(await store.saveShortlist(code, token, 0, items, true)).toBe(
      "handoff_unavailable",
    );
    const turn = await begin(token);
    expect(await store.finish(code, token, turn, "staff_handoff")).toBe(true);
    expect(await store.readShortlist(code, token)).toMatchObject({
      canShareKitchenConfirmation: true,
      kitchenConfirmation: false,
      feedback: null,
    });
    expect(await store.saveShortlist(code, token, 0, items, true)).toBe("ok");
    expect(await store.saveShortlist(code, token, 0, [], false)).toBe(
      "conflict",
    );
    expect(await store.saveFeedback(code, token, false)).toBe("first");
    expect(await store.saveFeedback(code, token, false)).toBe("ok");
    expect(await store.readShortlist(code, token)).toMatchObject({
      revision: 1,
      items,
      kitchenConfirmation: true,
      feedback: false,
    });
    expect(await inspector.pExpireTime(sessionKey)).toBe(expires);
    expect(await store.readShortlist(otherCode, token)).toBeNull();
    expect(await store.close(code, token)).toBe(true);
    expect(await store.readShortlist(code, token)).toBeNull();
    expect(await store.saveShortlist(code, token, 1, items, false)).toBe(
      "missing",
    );
  });
});
