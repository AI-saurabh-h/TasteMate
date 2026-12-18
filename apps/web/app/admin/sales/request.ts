import { redirect } from "next/navigation";
import type { components } from "../../../../../packages/contracts/generated/api";
import { apiOrigin } from "../../menu/guest-data";
import { sessionToken } from "../session";

export type SalesReport = components["schemas"]["PosSalesReport"];
export type SalesImport = components["schemas"]["SalesImport"];

export async function salesRequest(path = "", options?: RequestInit) {
  const token = await sessionToken();
  if (!token) redirect("/admin/login");
  const headers = new Headers(options?.headers);
  headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(new URL(`/v1/pos-sales${path}`, apiOrigin()), {
    ...options,
    headers,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  }).catch(() => null);
  if (response?.status === 401) redirect("/admin/login");
  return response;
}

export async function salesError(response: Response | null) {
  const result = await response?.json().catch(() => null);
  if (typeof result?.message === "string") return result.message;
  return "The sales service could not complete the request. Try again.";
}
