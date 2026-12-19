import { randomUUID } from "node:crypto";
import { withinHours } from "./voice-policy.store";
import { readVoice, signVoice, type VoiceClaims } from "./voice-tokens";

describe("Voice policy boundaries", () => {
  const time = (value: string) => Date.parse(`2026-12-15T${value}:00+05:30`);

  it("uses inclusive opening and exclusive closing in India time, including overnight hours", () => {
    const hours = { opensMinute: 22 * 60, closesMinute: 2 * 60 };
    expect(withinHours(hours, time("21:59"))).toBe(false);
    expect(withinHours(hours, time("22:00"))).toBe(true);
    expect(withinHours(hours, time("01:59"))).toBe(true);
    expect(withinHours(hours, time("02:00"))).toBe(false);
  });

  it("rejects a changed, expired or wrong-audience proof", () => {
    const env = jest.replaceProperty(process, "env", {
      ...process.env,
      VOICE_SIGNING_KEY: "fixture".repeat(6),
    });
    try {
      const now = 120_000;
      const fixture: VoiceClaims = {
        audience: "voice-pass",
        id: randomUUID(),
        tenantId: randomUUID(),
        outletId: randomUUID(),
        code: "exampleMenuQr123",
        browser: "browser",
        network: "network",
        session: "guest",
        revision: 1,
        platformRevision: 2,
        expires: now + 60_000,
        guestExpires: now + 300_000,
        mode: "mock",
      };
      const signed = signVoice(fixture);
      expect(readVoice(signed, "voice-pass", now)).toEqual(fixture);
      expect(() => readVoice(signed, "voice-lease", now)).toThrow();
      expect(() => readVoice(signed, "voice-pass", fixture.expires)).toThrow();
      expect(() => readVoice("x" + signed, "voice-pass", now)).toThrow();
    } finally {
      env.restore();
    }
  });
});
