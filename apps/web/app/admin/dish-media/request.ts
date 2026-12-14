import type { components } from "../../../../../packages/contracts/generated/api";
import { sessionToken } from "../session";

export type MediaAsset = components["schemas"]["MediaAsset"];

export async function mediaRequest(
  path = "",
  options?: RequestInit & { duplex?: "half" },
) {
  const token = await sessionToken();
  if (!token) return new Response(null, { status: 401 });
  const origin = process.env.API_ORIGIN || "http://127.0.0.1:3001";
  return fetch(new URL(`/v1/dish-media${path}`, origin), {
    ...options,
    headers: { ...options?.headers, Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: options?.signal ?? AbortSignal.timeout(90000),
  }).catch(() => new Response(null, { status: 502 }));
}
