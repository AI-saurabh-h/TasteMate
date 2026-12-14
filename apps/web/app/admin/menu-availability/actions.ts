"use server";

import { revalidatePath } from "next/cache";
import { availabilityRequest, type StaffDishAvailability } from "./request";

export async function saveAvailability(
  dish: StaffDishAvailability,
  _previous: string,
  data: FormData,
) {
  const intent = data.get("intent");
  const option = data.get("stock");
  const stock =
    intent === "toggle"
      ? dish.stock === "available"
        ? "today"
        : "available"
      : option;
  if (stock !== "available" && stock !== "today" && stock !== "persistent")
    return "Choose a stock status.";
  const settings = intent === "settings";
  const clock = (name: string) => {
    const value = data.get(name);
    return typeof value === "string" && value ? value : null;
  };
  const response = await availabilityRequest(dish.dishId, {
    revision: dish.revision,
    stock,
    serviceFrom: settings ? clock("from") : dish.serviceFrom,
    serviceTo: settings ? clock("to") : dish.serviceTo,
  });
  if (response?.ok) {
    revalidatePath("/admin/menu-availability");
    return "Availability updated.";
  }
  const result = await response?.json().catch(() => null);
  return typeof result?.message === "string"
    ? result.message
    : "Could not update availability. Try again.";
}
