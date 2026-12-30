export const details = {
  ingredients: "Key ingredients",
  portion: "Portion",
  texture: "Texture by component",
  gravy: "Gravy thickness",
  aroma: "Aroma",
  colour: "Colour",
  temperature: "Serving temperature",
  prepStyle: "Preparation style",
  accompaniments: "Accompaniments",
  occasion: "Occasion",
  allergens: "Kitchen’s allergen declaration",
  servingSize: "Serving size",
  servingUnit: "Serving unit",
  source: "Source of declaration",
} as const;

/** The ingredients as the kitchen wrote them, one entry each. */
export function listedIngredients(ingredients?: string) {
  return [
    ...new Set(
      (ingredients ?? "")
        .split(/[,;\n]/)
        .map((listed) => listed.trim())
        .filter((listed) => listed && listed.length <= 80),
    ),
  ].slice(0, 40);
}

export const tastes = {
  sweetness: "Sweetness",
  sourness: "Sourness",
  bitterness: "Bitterness",
  saltiness: "Saltiness",
  umami: "Umami",
  heat: "Chilli heat",
} as const;
