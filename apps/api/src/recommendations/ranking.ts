import {
  BadRequestException,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  identifyIngredients,
  ingredientId,
  ingredientWords,
  withFamilies,
} from "@tastemate/shared/ingredients";
import { createHash } from "node:crypto";
import type { GuestDish } from "../catalogue/catalogue.dto";
import type { PublishedMenu } from "../publication/publication.dto";
import {
  type CandidateGroup,
  type Candidates,
  type CheckedLine,
  type CheckedRecommendation,
  type CheckRequest,
  type FactPreference,
  maxPartySize,
  pricingBasis,
  type RecommendationIntent,
  type Requirements,
} from "./recommendation.dto";

const maxPrice = Number.MAX_SAFE_INTEGER;
type GuestDishProfile = GuestDish["profile"];

function normalize(value?: string): string {
  return (
    value?.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase() ?? ""
  );
}

function matchesList(values: readonly string[] | undefined, expected: string) {
  return values?.some((value) => normalize(value) === expected) ?? false;
}

function textureLabel(value?: string) {
  const label = normalize(value);
  return /^(?:crispy|कुरकुरीत|क्रिस्पी)$/u.test(label) ? "crisp" : label;
}

function matchesTexture(profile: GuestDishProfile, rule: FactPreference) {
  const component = normalize(rule.component);
  const expected = textureLabel(rule.value);
  const approved = profile.recommendation?.textures?.filter(
    (fact) => normalize(fact.component) === component,
  );
  if (approved?.some((fact) => textureLabel(fact.texture) === expected))
    return true;
  if (component || (expected === "crisp" && approved?.length)) return false;

  const description = normalize(profile.texture);
  if (textureLabel(description) === expected) return true;

  // Older menus can record a leading texture description before structured tags.
  const [primary] = description.split(/[,;]|\s+with\s+/u, 1);
  return (
    expected === "crisp" &&
    textureLabel(primary.split(" ", 1)[0]) === expected &&
    !/\b(?:not|never|sometimes|only|if|when|unless)\b/u.test(description) &&
    !/\b(?:garnish|topping|side|accompaniment)\b/u.test(primary)
  );
}

function matchesFact(profile: GuestDishProfile, rule: FactPreference): boolean {
  const expected = normalize(rule.value);
  const facts = profile.recommendation;
  switch (rule.field) {
    case "occasion":
      if (facts?.demo && expected === "main course")
        return ["main", "filling", "light meal"].includes(
          normalize(profile.occasion),
        );
      if (facts?.demo && expected === "snack course")
        return ["snack", "light snack"].includes(normalize(profile.occasion));
      return normalize(profile.occasion) === expected;
    case "ingredient":
      return matchesList(profile.ingredients?.split(/[,;\n]/), expected);
    case "excludedIngredient":
      return (
        matchesList(facts?.excludedIngredients, expected) &&
        !normalize(profile.ingredients).includes(expected)
      );
    case "preference":
      return matchesList(facts?.demo?.tags, expected);
    case "includedSide":
      return matchesList(facts?.includedSides, expected);
    case "texture":
      return matchesTexture(profile, rule);
    default:
      return normalize(profile[rule.field]) === expected;
  }
}

/** True only when the menu gives ingredients and none of the terms, or foods in their families, appear. */
function leavesOut(dish: GuestDish, terms: readonly string[] | undefined) {
  if (!terms?.length) return true;
  const { ingredients, allergens, recommendation } = dish.profile;
  // Keep phrases inside one field so "wheat, gram flour" is not "wheat gram".
  const fields = [
    dish.name,
    ...Object.values(dish.names ?? {}),
    ...(recommendation?.aliases ?? []),
    ...(ingredients?.split(/[,;\n]/) ?? []),
    allergens,
  ];
  const listed = fields.map((text) => ` ${ingredientWords(text).join(" ")} `);
  // An approved link adds a meaning. It never hides what the text says.
  const contained = withFamilies([
    ...fields.flatMap((text) => identifyIngredients(text)),
    ...(recommendation?.ingredientLinks?.map((link) => link.ingredientId) ??
      []),
  ]);
  return terms.every((term) => {
    const wanted = ingredientWords(term).join(" ");
    const known = ingredientId(term);
    if (
      !wanted ||
      (known
        ? contained.has(known)
        : listed.some((text) => text.includes(` ${wanted} `)))
    )
      return false;
    return (
      Boolean(normalize(ingredients)) ||
      matchesList(recommendation?.excludedIngredients, normalize(term))
    );
  });
}

function matchesDiet(
  profile: GuestDishProfile,
  diet: Requirements["diet"],
): boolean {
  switch (diet) {
    case "egg":
      return profile.containsEgg === true;
    case "vegan":
    case "jain":
      return (
        profile.menuMark === "veg" &&
        Boolean(profile.recommendation?.diets?.includes(diet))
      );
    case "veg":
    case "non-veg":
      return profile.menuMark === diet;
    default:
      return true;
  }
}

function fit(profile: GuestDishProfile, requirements: readonly Requirements[]) {
  let score = 0;
  for (const requirement of requirements) {
    if (!matchesDiet(profile, requirement.diet)) return null;
    for (const rule of requirement.tastes ?? []) {
      const value = profile[rule.field];
      const distance =
        typeof value === "number"
          ? Math.max(0, rule.min - value, value - rule.max)
          : null;
      if (rule.mode === "required") {
        if (distance !== 0) return null;
      } else {
        score += distance === null ? -2 : Math.max(-1, 4 - distance);
      }
    }
    for (const rule of requirement.facts ?? []) {
      const matches = matchesFact(profile, rule);
      if (rule.mode === "required" && !matches) return null;
      if (rule.mode === "preferred" && matches) score += 4;
    }
  }
  return score;
}

function servingCount(dish: GuestDish) {
  const serves = dish.profile.recommendation?.serves;
  return serves &&
    Number.isInteger(serves) &&
    serves > 0 &&
    serves <= maxPartySize
    ? serves
    : 0;
}

function isPrice(pricePaise: number) {
  return Number.isSafeInteger(pricePaise) && pricePaise >= 0;
}

function lightPreference(
  profile: GuestDishProfile,
): CheckedLine["lightPreferenceBasis"] {
  const occasions = normalize(profile.occasion).split(/[,;/]|\s+or\s+/u);
  if (
    occasions.some((value) =>
      /^(?:a\s+)?(?:light meal|light snack)$/u.test(value.trim()),
    )
  )
    return "light_meal";
  if (
    typeof profile.calories === "number" &&
    profile.servingSize &&
    profile.servingUnit
  )
    return "listed_calories";
  return undefined;
}

function compareLight(one: GuestDishProfile, two: GuestDishProfile) {
  const basis = [undefined, "listed_calories", "light_meal"] as const;
  const oneRank = basis.indexOf(lightPreference(one));
  const twoRank = basis.indexOf(lightPreference(two));
  if (oneRank !== twoRank) return twoRank - oneRank;
  if (oneRank === 1) return (one.calories ?? 0) - (two.calories ?? 0);
  return 0;
}

export function validateIntent(intent: RecommendationIntent) {
  const groups = new Set(intent.groups.map(({ id }) => id));
  const partySize = intent.groups.reduce(
    (total, group) => total + group.size,
    0,
  );
  if (groups.size !== intent.groups.length || partySize > maxPartySize)
    throw new BadRequestException(
      "Use unique diner groups of up to 24 people in total.",
    );
  for (const requirements of [intent, ...intent.groups]) {
    if (requirements.tastes?.some(({ min, max }) => min > max))
      throw new BadRequestException(
        "A taste range minimum exceeds its maximum.",
      );
    if (
      requirements.facts?.some(
        ({ field, component }) => field !== "texture" && component != null,
      )
    )
      throw new BadRequestException(
        "A component can only be specified for texture.",
      );
  }
}

export function prepareMenu(menu: PublishedMenu) {
  if (menu.availability?.version !== menu.version)
    throw new ServiceUnavailableException(
      "Current dish availability is unavailable.",
    );

  const all = new Map(menu.dishes.map((dish) => [dish.id, dish]));
  const statuses = new Map(
    menu.availability.dishes.map((dish) => [dish.dishId, dish.status]),
  );
  const revision = [...statuses].sort(([one], [two]) =>
    one < two ? -1 : one > two ? 1 : 0,
  );
  return {
    menuVersion: menu.version,
    availabilityRevision: createHash("sha256")
      .update(JSON.stringify(revision))
      .digest("hex"),
    dishes: all,
    available: new Map(
      [...all].filter(
        ([id, dish]) =>
          statuses.get(id) === "available" && isPrice(dish.pricePaise),
      ),
    ),
  };
}

type Menu = ReturnType<typeof prepareMenu>;

function resultBase(menu: Menu) {
  return {
    menuVersion: menu.menuVersion,
    availabilityRevision: menu.availabilityRevision,
    ...pricingBasis,
  };
}

export function rankCandidates(
  menu: Menu,
  intent: RecommendationIntent,
): Candidates {
  const base = resultBase(menu);
  if (intent.staffHandoff)
    return { ...base, status: "staff_handoff", groups: [] };

  const anchor =
    intent.pairWithDishId && menu.available.get(intent.pairWithDishId);
  const pairings = new Set(
    anchor ? anchor.profile.recommendation?.pairingDishIds : undefined,
  );
  const ceiling = intent.budgetPaise ?? maxPrice;

  function groupCandidates(
    groupId: string | null,
    size: number,
    requirements: Requirements[],
  ): CandidateGroup {
    const ranked = [];
    for (const dish of menu.available.values()) {
      if (
        intent.excludeDishIds?.includes(dish.id) ||
        !leavesOut(dish, intent.excludedIngredients)
      )
        continue;
      const score = fit(dish.profile, requirements);
      const serves = servingCount(dish);
      if (
        score === null ||
        dish.pricePaise > ceiling ||
        dish.pricePaise < (intent.minPricePaise ?? 0) ||
        (intent.requireFullPortions && !serves)
      )
        continue;

      const wanted = serves ? Math.ceil(size / serves) : 1;
      const affordable = dish.pricePaise
        ? Math.floor(ceiling / dish.pricePaise)
        : wanted;
      const suggestedQuantity = Math.min(wanted, affordable);
      const approvedPairing = pairings.has(dish.id);
      const coversGroup = serves * suggestedQuantity >= size;
      const demo = dish.profile.recommendation?.demo;
      const focus = new Set(
        requirements.flatMap(
          (req) =>
            req.facts
              ?.filter((f) => f.field === "preference")
              .map((f) => f.value) ?? [],
        ),
      );
      let relevance = 0;
      if (demo && focus.size) {
        if (demo.tags.includes("bread")) relevance -= 30;
        if (
          demo.tags.includes("dessert") &&
          !focus.has("dessert") &&
          !focus.has("sweet")
        )
          relevance -= 15;
        if (focus.has("quick")) relevance -= demo.minutes;
        if (focus.has("popular")) relevance += demo.ratingTenths;
        if (focus.has("protein")) relevance += demo.proteinGrams;
        if (focus.has("rich")) relevance += demo.richness;
        if (focus.has("low oil")) relevance -= demo.oiliness;
      }
      ranked.push({
        score:
          score +
          relevance +
          (intent.preferFilling &&
          /^(?:filling|hearty|full meal)$/iu.test(
            dish.profile.occasion?.trim() ?? "",
          )
            ? 2
            : 0) +
          (approvedPairing ? 2 : 0) +
          (coversGroup ? 2 : serves ? 1 : 0),
        dish: {
          ...dish,
          approvedPairing,
          coversGroup,
          suggestedQuantity,
          suggestedSubtotalPaise: dish.pricePaise * suggestedQuantity,
        },
      });
    }
    ranked.sort(
      (one, two) =>
        two.score - one.score ||
        (intent.preferLight
          ? compareLight(one.dish.profile, two.dish.profile)
          : 0) ||
        one.dish.suggestedSubtotalPaise - two.dish.suggestedSubtotalPaise ||
        (one.dish.id < two.dish.id ? -1 : one.dish.id > two.dish.id ? 1 : 0),
    );
    return { groupId, dishes: ranked.map(({ dish }) => dish) };
  }

  const groups = intent.groups.map((group) =>
    groupCandidates(group.id, group.size, [intent, group]),
  );
  if (intent.groups.length > 1) {
    const size = intent.groups.reduce((sum, group) => sum + group.size, 0);
    groups.push(groupCandidates(null, size, [intent, ...intent.groups]));
  }
  return {
    ...base,
    status: groups.some((group) => group.dishes.length) ? "ready" : "no_match",
    groups,
  };
}

export function recheckSelection(
  menu: Menu,
  input: CheckRequest,
): CheckedRecommendation {
  const base = resultBase(menu);
  const selectedIds = [...new Set(input.selection.map(({ dishId }) => dishId))];
  function reject(
    status: Exclude<CheckedRecommendation["status"], "verified">,
  ) {
    return {
      ...base,
      status,
      lines: [],
      subtotalPaise: null,
      invalidatedDishIds: selectedIds,
      coversParty: false,
    };
  }
  if (input.intent.staffHandoff) return reject("staff_handoff");
  if (input.menuVersion !== menu.menuVersion) return reject("menu_changed");
  if (input.availabilityRevision !== menu.availabilityRevision)
    return reject("availability_changed");

  const groups = new Map(input.intent.groups.map((group) => [group.id, group]));
  const seen = new Set<string>();
  const portions = new Map<string | null, number>();
  const lines: CheckedLine[] = [];
  let total = 0n;
  for (const line of input.selection) {
    const dish = menu.available.get(line.dishId);
    const group = line.groupId === null ? undefined : groups.get(line.groupId);
    const key = `${line.groupId ?? ""}:${line.dishId}`;
    if (input.intent.excludeDishIds?.includes(line.dishId))
      return reject("ineligible");
    if (!dish || (!group && line.groupId !== null) || seen.has(key))
      return reject("ineligible");
    if (
      !leavesOut(dish, input.intent.excludedIngredients) ||
      dish.pricePaise < (input.intent.minPricePaise ?? 0)
    )
      return reject("ineligible");
    const applicable = group ? [group] : input.intent.groups;
    if (fit(dish.profile, [input.intent, ...applicable]) === null)
      return reject("ineligible");
    seen.add(key);

    const serves = servingCount(dish);
    if (input.intent.requireFullPortions && !serves)
      return reject("unverified_portions");
    portions.set(
      line.groupId,
      (portions.get(line.groupId) ?? 0) + serves * line.quantity,
    );
    const subtotal = BigInt(dish.pricePaise) * BigInt(line.quantity);
    total += subtotal;
    if (total > BigInt(input.intent.budgetPaise ?? maxPrice))
      return reject("over_budget");
    const lightPreferenceBasis = input.intent.preferLight
      ? lightPreference(dish.profile)
      : undefined;
    lines.push({
      ...line,
      dish,
      subtotalPaise: Number(subtotal),
      ...(lightPreferenceBasis && { lightPreferenceBasis }),
    });
  }
  const unmet = input.intent.groups.reduce(
    (sum, group) =>
      sum + Math.max(0, group.size - (portions.get(group.id) ?? 0)),
    0,
  );
  const coversParty = (portions.get(null) ?? 0) >= unmet;
  if (input.intent.requireFullPortions && !coversParty)
    return reject("unverified_portions");

  return {
    ...base,
    status: "verified",
    lines,
    subtotalPaise: Number(total),
    invalidatedDishIds: [],
    coversParty,
  };
}
