import { redirect } from "next/navigation";
import type { components } from "../../../../../packages/contracts/generated/api";
import { sessionToken } from "../session";

type Schemas = components["schemas"];
export type PublicationStatus = Schemas["PublicationStatus"];
export type LocaleDraft = Schemas["LocaleDraft"];
export type SaveLocale = Schemas["SaveLocale"];
export type PublishMenu = Schemas["PublishMenu"];
export type RestoreMenu = Schemas["RestoreMenu"];
export type PublishedMenu = Schemas["PublishedMenu"];
export type MenuVersion = Schemas["MenuVersion"];

export const publicationPath = "/admin/menu-publication";

export async function publicationRequest(
  path = "",
  method: "GET" | "POST" | "PUT" = "GET",
  input?: LocaleDraft | SaveLocale | PublishMenu | RestoreMenu,
) {
  const token = await sessionToken();
  if (!token) redirect("/admin/login");
  const origin = process.env.API_ORIGIN || "http://127.0.0.1:3001";
  const response = await fetch(new URL(`/v1/menu-publication${path}`, origin), {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: input ? JSON.stringify(input) : undefined,
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  }).catch(() => null);
  if (response?.status === 401) redirect("/admin/login");
  return response;
}

export async function publishedMenu(
  locale: LocaleDraft["locale"],
): Promise<PublishedMenu | null> {
  const origin = process.env.API_ORIGIN || "http://127.0.0.1:3001";
  const response = await fetch(
    new URL(`/v1/public/menu?locale=${locale}`, origin),
    {
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    },
  ).catch(() => null);
  return response?.ok ? response.json() : null;
}
