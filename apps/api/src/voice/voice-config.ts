import { createHmac, timingSafeEqual } from "node:crypto";
import { ServiceUnavailableException } from "@nestjs/common";
import { isFeatureEnabled } from "../feature-flags";

export const passMs = 60_000;
export const leaseMs = 300_000;
export const idleMs = 30_000;
export const reconnectMs = 10_000;
export const maxHourly = 120;
export const turnstileAction = "voice_admission";

function limit(name: string, fallback: number, max: number) {
  const value = process.env[name];
  if (value === undefined || value === "") return fallback;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1 || number > max)
    throw new ServiceUnavailableException("The voice plan is unavailable.");
  return number;
}

export function plan() {
  return {
    hourly: limit("VOICE_PLAN_HOURLY_STARTS", 30, maxHourly),
    daily: limit("VOICE_PLAN_DAILY_STARTS", 90, 1000),
    monthlyMinutes: limit("VOICE_PLAN_MONTHLY_MINUTES", 300, 100_000),
    concurrent: limit("VOICE_PLAN_CONCURRENT", 2, 30),
  };
}

export function platformEnabled() {
  return (
    isFeatureEnabled("voice_enabled") &&
    process.env.VOICE_PLATFORM_PAUSED !== "true"
  );
}

export function sameSecret(
  expected: string | undefined,
  supplied: string | undefined,
) {
  if (!expected || !supplied) return false;
  const one = Buffer.from(expected);
  const two = Buffer.from(supplied);
  return one.length === two.length && timingSafeEqual(one, two);
}

export function signingKey() {
  const key = process.env.VOICE_SIGNING_KEY;
  if (!key || Buffer.byteLength(key) < 32)
    throw new ServiceUnavailableException("Voice passes are unavailable.");
  return key;
}

export function scopedDigest(key: string, kind: string, value: string) {
  return createHmac("sha256", key)
    .update(kind)
    .update("\0")
    .update(value)
    .digest("hex");
}

export function kolkataClock(now: number) {
  const local = new Date(now + 330 * 60_000).toISOString();
  return {
    minute: Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16)),
    hour: local.slice(0, 13),
    day: local.slice(0, 10),
    month: local.slice(0, 7) + "-01",
  };
}
