import { redirect } from "next/navigation";
import type { components } from "../../../../../packages/contracts/generated/api";
import { apiOrigin } from "../../menu/guest-data";
import { sessionToken } from "../session";

export type StaffAvailability = components["schemas"]["StaffAvailability"];
export type StaffDishAvailability =
  components["schemas"]["StaffDishAvailability"];
export type UpdateDishAvailability =
  components["schemas"]["UpdateDishAvailability"];

export async function availabilityRequest(
  dishId?: string,
  input?: UpdateDishAvailability,
) {
  const token = await sessionToken();
  if (!token) redirect("/admin/login");
  const path = dishId ? `/${encodeURIComponent(dishId)}` : "";
  const response = await fetch(
    new URL(`/v1/menu-availability${path}`, apiOrigin()),
    {
      method: input ? "PUT" : "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: input ? JSON.stringify(input) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    },
  ).catch(() => null);
  if (response?.status === 401) redirect("/admin/login");
  return response;
}
