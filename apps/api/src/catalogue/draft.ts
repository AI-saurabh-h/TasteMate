import type { DishProfile } from "./catalogue.dto";

export class CatalogueInputError extends Error {}

export interface CatalogueLabel {
  id: string;
  name: string;
}

export interface PricedOption extends CatalogueLabel {
  pricePaise: number;
}

export interface DishDraft extends CatalogueLabel {
  categoryId: string;
  profile?: DishProfile;
  variants: PricedOption[];
  addOns: PricedOption[];
}

export interface CatalogueDraft {
  categories: CatalogueLabel[];
  dishes: DishDraft[];
  priceOverrides: Record<string, number>;
}

export type PriceSource = "master" | "outlet-override" | "outlet-local";
type EffectiveOption = PricedOption & { priceSource: PriceSource };
type EffectiveDish = Omit<DishDraft, "variants" | "addOns"> & {
  variants: EffectiveOption[];
  addOns: EffectiveOption[];
};

export function emptyDraft(): CatalogueDraft {
  return { categories: [], dishes: [], priceOverrides: {} };
}

export function assertPaise(price: number): void {
  if (!Number.isSafeInteger(price) || price < 0) {
    throw new CatalogueInputError("Prices must be nonnegative integer paise.");
  }
}

function assertUniqueLabels(labels: CatalogueLabel[]): Set<string> {
  const ids = new Set<string>();
  for (const label of labels) {
    if (!label.name.trim() || !label.id.trim() || ids.has(label.id)) {
      throw new CatalogueInputError(
        "Catalogue entries need a name and a unique stable ID.",
      );
    }
    ids.add(label.id);
  }
  return ids;
}

export function previewCatalogue(
  master: CatalogueDraft,
  outlet: CatalogueDraft,
) {
  const categories = [...master.categories, ...outlet.categories];
  const categoryIds = assertUniqueLabels(categories);
  const dishes = [...master.dishes, ...outlet.dishes];
  assertUniqueLabels(dishes);
  for (const dish of dishes) {
    if (!categoryIds.has(dish.categoryId) || dish.variants.length === 0) {
      throw new CatalogueInputError(
        "Each dish needs a category and at least one variant.",
      );
    }
  }

  const masterOptions = master.dishes.flatMap((dish) => [
    ...dish.variants,
    ...dish.addOns,
  ]);
  const outletOptions = outlet.dishes.flatMap((dish) => [
    ...dish.variants,
    ...dish.addOns,
  ]);
  assertUniqueLabels([...masterOptions, ...outletOptions]);
  const inheritedOptionIds = new Set(masterOptions.map(({ id }) => id));
  for (const { pricePaise } of [...masterOptions, ...outletOptions]) {
    assertPaise(pricePaise);
  }
  if (Object.keys(master.priceOverrides).length > 0) {
    throw new CatalogueInputError("Price overrides belong to outlet drafts.");
  }
  // An old override stays in the draft if a master option is removed. It has
  // no effect until that stable ID exists again, and can still be cleared.
  for (const price of Object.values(outlet.priceOverrides)) {
    assertPaise(price);
  }

  function resolve(option: PricedOption): EffectiveOption {
    if (!inheritedOptionIds.has(option.id)) {
      return { ...option, priceSource: "outlet-local" };
    }
    if (Object.hasOwn(outlet.priceOverrides, option.id)) {
      return {
        ...option,
        pricePaise: outlet.priceOverrides[option.id],
        priceSource: "outlet-override",
      };
    }
    return { ...option, priceSource: "master" };
  }

  const effectiveDishes: EffectiveDish[] = dishes.map((dish) => ({
    ...dish,
    variants: dish.variants.map(resolve),
    addOns: dish.addOns.map(resolve),
  }));
  return { categories, dishes: effectiveDishes };
}

export function changePriceOverride(
  draft: CatalogueDraft,
  master: CatalogueDraft,
  optionId: string,
  pricePaise: number | null,
): CatalogueDraft {
  if (pricePaise === null) {
    const priceOverrides = { ...draft.priceOverrides };
    delete priceOverrides[optionId];
    return { ...draft, priceOverrides };
  }

  assertPaise(pricePaise);
  const exists = master.dishes.some((dish) =>
    [...dish.variants, ...dish.addOns].some(({ id }) => id === optionId),
  );
  if (!exists)
    throw new CatalogueInputError("Only inherited options can be overridden.");
  return {
    ...draft,
    priceOverrides: { ...draft.priceOverrides, [optionId]: pricePaise },
  };
}
