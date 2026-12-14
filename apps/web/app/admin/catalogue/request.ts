import { redirect } from "next/navigation";
import { sessionToken } from "../session";
import type { DraftUpdate } from "./types";

export async function catalogueRequest(
  method: "GET" | "PUT" | "POST",
  input?: DraftUpdate | { outletRevision: number },
  endpoint: "" | "/review" = "",
) {
  const token = await sessionToken();
  if (!token) redirect("/admin/login");
  const origin = process.env.API_ORIGIN || "http://127.0.0.1:3001";
  const response = await fetch(
    new URL(`/v1/catalogue/outlet-draft${endpoint}`, origin),
    {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: input ? JSON.stringify(input) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    },
  ).catch(() => null);
  if (response?.status === 401) redirect("/admin/login");
  return response;
}
