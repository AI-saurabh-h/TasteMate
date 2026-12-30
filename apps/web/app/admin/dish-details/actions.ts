"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { catalogueRequest } from "../catalogue/request";
import { saveDraft } from "../catalogue/actions";
import type { OutletDraft } from "../catalogue/types";
import { details, listedIngredients, tastes } from "./fields";

function lines(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string"
    ? [
        ...new Set(
          value
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean),
        ),
      ]
    : [];
}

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

  const paidExtras = [];
  const existingExtras = new Map(
    target.profile?.paidExtras?.map((extra) => [
      extra.name.toLowerCase(),
      extra.id,
    ]),
  );
  const extraNames = new Set<string>();
  for (const line of lines(form, "paidExtras")) {
    const match = /^([^|]+)\|\s*(\d+)(?:\.(\d{1,2}))?$/.exec(line);
    const name = match?.[1].trim();
    if (!match || !name)
      return "Enter one paid extra per line as Name | Price, for example Extra chutney | 20.00.";
    const key = name.toLowerCase();
    const paise =
      BigInt(match[2]) * 100n + BigInt((match[3] ?? "").padEnd(2, "0"));
    if (extraNames.has(key) || paise > BigInt(Number.MAX_SAFE_INTEGER))
      return "Use a unique name and a valid price for each paid extra.";
    extraNames.add(key);
    paidExtras.push({
      id: existingExtras.get(key) ?? randomUUID(),
      name,
      pricePaise: Number(paise),
    });
  }

  const publishedFields = Object.fromEntries(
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
  const pairingDishIds: string[] = [];
  for (const name of lines(form, "pairings")) {
    const matches = snapshot.draft.dishes.filter(
      (dish) => dish.id !== dishId && dish.name.trim() === name,
    );
    if (matches.length !== 1)
      return `Pairing “${name}” must match one other dish in the draft.`;
    pairingDishIds.push(matches[0].id);
  }
  const textures = lines(form, "textures").map((line) => {
    const separator = line.indexOf(":");
    return separator < 0
      ? { texture: line }
      : {
          component: line.slice(0, separator).trim(),
          texture: line.slice(separator + 1).trim(),
        };
  });
  const serves = form.get("serves");
  const diets = form
    .getAll("additionalDiet")
    .filter(
      (value): value is "vegan" | "jain" =>
        value === "vegan" || value === "jain",
    );
  const excludedIngredients = lines(form, "excludedIngredients");
  const includedSides = lines(form, "includedSides");
  const aliases = lines(form, "aliases");
  const ingredients = form.get("ingredients");
  const listed = listedIngredients(
    typeof ingredients === "string" ? ingredients : "",
  );
  const ingredientLinks = listed.flatMap((name) => {
    const ingredientId = form.get(`ingredient:${name}`);
    return typeof ingredientId === "string" && ingredientId
      ? [{ listed: name, ingredientId }]
      : [];
  });
  const confirmed = form.get("ingredientsComplete") === "on";
  if (confirmed && !listed.length)
    return "List the ingredients before confirming that the list is complete.";
  // An earlier confirmation was about a different list.
  const outdated =
    confirmed &&
    target.profile?.recommendation?.ingredientsComplete === true &&
    listed.join() !== listedIngredients(target.profile.ingredients).join();
  const recommendation = {
    ...(typeof serves === "string" &&
      serves.trim() && { serves: Number(serves) }),
    ...(diets.length > 0 && { diets }),
    ...(excludedIngredients.length > 0 && { excludedIngredients }),
    ...(ingredientLinks.length > 0 && { ingredientLinks }),
    ...(confirmed && !outdated && { ingredientsComplete: true }),
    ...(includedSides.length > 0 && { includedSides }),
    ...(textures.length > 0 && { textures }),
    ...(pairingDishIds.length > 0 && { pairingDishIds }),
    ...(aliases.length > 0 && { aliases }),
  };
  const profile = Object.keys(recommendation).length
    ? { ...publishedFields, paidExtras, recommendation }
    : { ...publishedFields, paidExtras };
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
  return outdated
    ? "Dish details saved. The ingredients changed, so ask the kitchen to confirm the full list again."
    : "Dish details saved.";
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
