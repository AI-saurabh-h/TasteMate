import {
  BadRequestException,
  ServiceUnavailableException,
} from "@nestjs/common";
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

function textureTag(value: string) {
  const tag = normalize(value);
  if (/^(?:crisp|crispy|crunchy|कुरकुर[ाीे]|खस्ता|खुसखुशीत|कुरकुरीत)$/u.test(tag))
    return "crisp";
  if (/^(?:soft|मऊ|नरम|मुलायम)$/u.test(tag)) return "soft";
  return tag;
}

function texturePart(value?: string) {
  const part = normalize(value);
  if (/^(?:outer|outside|exterior|crust|outer layer)$/u.test(part))
    return "exterior";
  if (/^(?:inside|interior|centre|center)$/u.test(part)) return "inside";
  return part;
}

// Match complete published tags. A crisp garnish, a dish name, or a
// description like "not crispy" cannot establish the dish's texture.
function textureEvidence(
  profile: GuestDishProfile,
  rule: FactPreference,
): string | undefined {
  const wanted = textureTag(rule.value);
  const part = texturePart(rule.component);
  const matches = (texture: string, component?: string) => {
    const actual = texturePart(component);
    if (textureTag(texture) !== wanted) return false;
    if (part === actual) return true;
    if (part === "inside") return actual === "filling";
    return !part && wanted === "crisp" && actual === "exterior";
  };
  for (const fact of profile.recommendation?.textures ?? []) {
    if (matches(fact.texture, fact.component))
      return [fact.texture, fact.component].filter(Boolean).join(" ");
  }
  for (const label of profile.texture?.split(/[,;/]|\s+and\s+/iu) ?? []) {
    const tag = label.trim().replace(/\.$/u, "");
    if (matches(tag)) return tag;
    const parsed =
      /^([\p{L}\p{M}]+)\s+(?:on (?:the )?)?(exterior|outside|crust|inside|centre|center|filling)$/iu.exec(
        tag,
      );
    if (parsed && matches(parsed[1], parsed[2])) return tag;
  }
  return undefined;
}

function matchesFact(profile: GuestDishProfile, rule: FactPreference): boolean {
  const expected = normalize(rule.value);
  const facts = profile.recommendation;
  switch (rule.field) {
    case "ingredient":
      return matchesList(profile.ingredients?.split(/[,;\n]/), expected);
    case "excludedIngredient":
      return (
        matchesList(facts?.excludedIngredients, expected) &&
        !normalize(profile.ingredients).includes(expected)
      );
    case "includedSide":
      return matchesList(facts?.includedSides, expected);
    case "texture":
      return Boolean(textureEvidence(profile, rule));
    default:
      return normalize(profile[rule.field]) === expected;
  }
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
      if (intent.excludeDishIds?.includes(dish.id)) continue;
      const score = fit(dish.profile, requirements);
      const serves = servingCount(dish);
      if (
        score === null ||
        dish.pricePaise > ceiling ||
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
      ranked.push({
        score:
          score +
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
    const matchedTextures = [input.intent, ...applicable].flatMap(({ facts }) =>
      (facts ?? []).flatMap((rule) => {
        if (rule.field !== "texture") return [];
        const evidence = textureEvidence(dish.profile, rule);
        return evidence ? [evidence] : [];
      }),
    );
    lines.push({
      ...(matchedTextures.length && { matchedTextures }),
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
