import { redirect } from "next/navigation";
import type { components } from "../../../../../packages/contracts/generated/api";
import { apiOrigin } from "../../menu/guest-data";
import { sessionToken } from "../session";

export type MenuQrStatus = components["schemas"]["MenuQrStatus"];

export async function qrRequest(
  method: "GET" | "POST" = "GET",
  currentCode?: string | null,
) {
  const token = await sessionToken();
  if (!token) redirect("/admin/login");
  const response = await fetch(new URL("/v1/menu-qr", apiOrigin()), {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: method === "POST" ? JSON.stringify({ currentCode }) : undefined,
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  }).catch(() => null);
  if (response?.status === 401) redirect("/admin/login");
  return response;
}
