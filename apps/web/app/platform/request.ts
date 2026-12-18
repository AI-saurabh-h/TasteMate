import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { apiOrigin } from "../menu/guest-data";

export const platformCookie = "tastemate_platform_session";

export function platformFetch(path: string, options?: RequestInit) {
  return fetch(new URL(`/v1/platform${path}`, apiOrigin()), {
    ...options,
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
}

export async function platformRequest(
  path = "",
  method: "GET" | "POST" | "PUT" = "GET",
  body?: object,
) {
  const token = (await cookies()).get(platformCookie)?.value;
  if (!token) redirect("/platform/login");
  const response = await platformFetch(path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body && { "Content-Type": "application/json" }),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response?.status === 401) redirect("/platform/login");
  return response;
}
