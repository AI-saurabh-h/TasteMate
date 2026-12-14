import type { components } from "../../../../packages/contracts/generated/api";

export type GuestQrMenu = components["schemas"]["GuestQrMenu"];
export type GuestDish = components["schemas"]["GuestDish"];
export type PublishedAsset = components["schemas"]["PublishedAsset"];
export type MenuLocale = "en" | "hi" | "mr";
export const qrCodePattern = /^[A-Za-z0-9_-]{16}$/;

type Cached = { data: GuestQrMenu; checkedAt: number };
const runtime = globalThis as typeof globalThis & {
  tasteMateGuestMenus?: Map<string, Cached>;
};
const snapshots = (runtime.tasteMateGuestMenus ??= new Map<string, Cached>());
const freshnessMs = 5 * 60 * 1000;
const maxEntries = 48;

export function invalidateGuestQr(code: string) {
  for (const key of snapshots.keys()) {
    if (key.startsWith(`${code}/`)) snapshots.delete(key);
  }
}

export function apiOrigin() {
  return process.env.API_ORIGIN || "http://127.0.0.1:3001";
}

export async function getGuestMenu(code: string, locale: MenuLocale) {
  if (!qrCodePattern.test(code)) return { state: "missing" } as const;
  const key = `${code}/${locale}`;
  const url = new URL(`/v1/public/qr/${code}?locale=${locale}`, apiOrigin());
  const response = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(2000),
  }).catch(() => null);
  if (response?.ok) {
    const data: GuestQrMenu = await response.json();
    snapshots.delete(key);
    if (data.menu) {
      snapshots.set(key, { data, checkedAt: Date.now() });
      if (snapshots.size > maxEntries) {
        const oldest = snapshots.keys().next().value;
        if (oldest) snapshots.delete(oldest);
      }
    }
    return { state: "live", data } as const;
  }
  if (response && response.status < 500) {
    invalidateGuestQr(code);
    return {
      state: response.status === 404 ? "missing" : "unavailable",
    } as const;
  }
  const saved = snapshots.get(key);
  if (saved && Date.now() - saved.checkedAt < freshnessMs) {
    return { state: "stale", ...saved } as const;
  }
  snapshots.delete(key);
  return { state: "unavailable" } as const;
}
