import type { components } from "../../../../../packages/contracts/generated/api";
import { sessionToken } from "../session";

export type ImportStatus = components["schemas"]["ImportStatus"];
export type MenuImport = components["schemas"]["MenuImport"];
export type ApplyImport = components["schemas"]["ApplyImport"];

export async function importRequest(
  path = "",
  options?: RequestInit & { duplex?: "half" },
) {
  const token = await sessionToken();
  if (!token) return new Response(null, { status: 401 });
  const origin = process.env.API_ORIGIN || "http://127.0.0.1:3001";
  return fetch(new URL(`/v1/menu-imports${path}`, origin), {
    ...options,
    headers: { ...options?.headers, Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: options?.signal ?? AbortSignal.timeout(30000),
  }).catch(() => new Response(null, { status: 502 }));
}
