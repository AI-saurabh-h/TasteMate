import type { DishDraft } from "./draft";
import type { DishProfile, MenuReview } from "./catalogue.dto";

const publicDetails = [
  "ingredients",
  "portion",
  "texture",
  "gravy",
  "aroma",
  "colour",
  "temperature",
  "prepStyle",
  "accompaniments",
  "occasion",
  "allergens",
  "servingSize",
  "servingUnit",
] as const;
const tasteScores = [
  "sweetness",
  "sourness",
  "bitterness",
  "saltiness",
  "umami",
  "heat",
] as const;

function guestProfile(
  profile: DishProfile,
  approvedDishIds: ReadonlySet<string>,
  dishId: string,
): MenuReview["preview"][number]["profile"] {
  const facts: MenuReview["preview"][number]["profile"] = {};
  for (const field of publicDetails) {
    const value = profile[field]?.trim();
    if (value) facts[field] = value;
  }
  for (const field of tasteScores) {
    const value = profile[field];
    if (typeof value === "number") facts[field] = value;
  }
  if (profile.diet) facts.menuMark = profile.diet === "veg" ? "veg" : "non-veg";
  if (profile.diet === "egg") facts.containsEgg = true;
  if (typeof profile.calories === "number") facts.calories = profile.calories;
  if (profile.paidExtras?.length) facts.paidExtras = profile.paidExtras;
  const recommendation = profile.recommendation;
  if (recommendation) {
    facts.recommendation = {
      ...recommendation,
      pairingDishIds: recommendation.pairingDishIds?.filter(
        (id) => id !== dishId && approvedDishIds.has(id),
      ),
    };
  }
  return facts;
}

export function reviewMenu(
  dishes: DishDraft[],
  outletRevision: number,
  approved: boolean,
  labellingRequired: boolean,
): MenuReview {
  const blockers = dishes.length ? [] : ["Add at least one dish."];
  for (const { name, profile } of dishes) {
    const hasCalories = typeof profile?.calories === "number";
    const hasDeclaration = Boolean(
      profile?.diet ||
      profile?.allergens?.trim() ||
      hasCalories ||
      profile?.recommendation?.excludedIngredients?.length ||
      profile?.recommendation?.ingredientsComplete ||
      profile?.recommendation?.diets?.length,
    );
    const missing: string[] = [];
    if (labellingRequired && !profile?.diet) missing.push("diet declaration");
    if (labellingRequired && !hasCalories) missing.push("calories per serving");
    if (labellingRequired && !profile?.allergens?.trim())
      missing.push("allergen declaration");
    if (
      (labellingRequired || hasCalories) &&
      (!profile?.servingSize?.trim() || !profile.servingUnit?.trim())
    )
      missing.push("serving size and unit");
    if ((labellingRequired || hasDeclaration) && !profile?.source?.trim())
      missing.push("declaration source");
    if (missing.length) blockers.push(`${name}: enter ${missing.join(", ")}.`);
    if (
      profile?.recommendation?.ingredientsComplete &&
      !profile.ingredients?.trim()
    )
      blockers.push(
        `${name}: list the ingredients before confirming that the list is complete.`,
      );
    if (profile?.recommendation?.diets?.length && profile.diet !== "veg")
      blockers.push(
        `${name}: confirm the vegetarian declaration before marking vegan or Jain.`,
      );
  }

  const readyToPublish = approved && !blockers.length;
  const approvedDishIds = new Set(dishes.map(({ id }) => id));
  return {
    outletRevision,
    approved,
    readyToPublish,
    blockers,
    preview: readyToPublish
      ? dishes.map((dish) => ({
          id: dish.id,
          name: dish.name,
          pricePaise: dish.variants[0].pricePaise,
          profile: guestProfile(dish.profile ?? {}, approvedDishIds, dish.id),
        }))
      : [],
  };
}
