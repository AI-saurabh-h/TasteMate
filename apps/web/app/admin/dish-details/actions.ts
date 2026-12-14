"use server";

import { revalidatePath } from "next/cache";
import { catalogueRequest } from "../catalogue/request";
import { saveDraft } from "../catalogue/actions";
import type { OutletDraft } from "../catalogue/types";
import { details, tastes } from "./fields";

export async function saveDetails(
  dishId: string,
  revision: number,
  _previous: string,
  form: FormData,
) {
  const response = await catalogueRequest("GET");
  if (!response?.ok) return "The menu draft is temporarily unavailable.";
  const snapshot: OutletDraft = await response.json();
  if (snapshot.outletRevision !== revision)
    return "The menu changed. Reload before saving.";
  const target = snapshot.draft.dishes.find(({ id }) => id === dishId);
  if (!target) return "This dish is no longer in the draft.";

  const profile = Object.fromEntries(
    [
      ...Object.keys(details),
      ...Object.keys(tastes),
      "diet",
      "calories",
    ].flatMap((key) => {
      const value = form.get(key);
      if (typeof value !== "string" || !value.trim()) return [];
      const numeric = Object.hasOwn(tastes, key) || key === "calories";
      return [[key, numeric && value !== "na" ? Number(value) : value.trim()]];
    }),
  );
  const result = await saveDraft({
    masterRevision: snapshot.masterRevision,
    outletRevision: revision,
    draft: {
      ...snapshot.draft,
      dishes: snapshot.draft.dishes.map((dish) =>
        dish.id === dishId ? { ...dish, profile } : dish,
      ),
    },
  });
  if (result.revision === undefined)
    return result.message || "Could not save dish details.";
  revalidatePath("/admin/dish-details");
  return "Dish details saved.";
}

export async function approveDetails(revision: number) {
  const response = await catalogueRequest(
    "POST",
    { outletRevision: revision },
    "/review",
  );
  if (response?.ok) {
    revalidatePath("/admin/dish-details");
    return "Dish details approved.";
  }
  if (response?.status === 409)
    return "The menu changed. Reload before approving.";
  if (response?.status === 400) {
    const { message } = await response.json();
    if (typeof message === "string") return message;
  }
  return "The review service is temporarily unavailable.";
}
