import { dishIdPattern } from "../catalogue/catalogue.dto";
import { isFeatureEnabled } from "../feature-flags";
import { HttpException, HttpStatus } from "@nestjs/common";
import { tokenAllowanceMessage } from "../billing/token-access";
import type { Locale } from "../publication/publication.dto";
import type { ChatReply } from "./chat.dto";

export const turnOutcomes = [
  "recommendation",
  "clarification",
  "staff_handoff",
  "menu_fallback",
] as const;
const diets = ["veg", "non-veg", "egg", "vegan", "jain"] as const;

const styles = ["en", "hi", "mr", "hi-Latn", "mr-Latn"] as const;

const textures = [
  "crispy",
  "soft",
  "creamy",
  "chewy",
  "flaky",
  "spongy",
  "smooth",
  "juicy",
  "firm",
  "tender",
  "silky",
  "airy",
  "springy",
  "buttery",
] as const;
const preferences = [
  "quick",
  "light",
  "filling",
  "comfort",
  "mild",
  "spicy",
  "sweet",
  "savoury",
  "rich",
  "protein",
  "popular",
  "paneer",
  "snack",
  "dessert",
  "low oil",
] as const;
const detailTopics = [
  "course",
  "price",
  "portion",
  "minutes",
  "heat",
  "sweetness",
  "texture",
  "ingredients",
  "colour",
] as const;

export interface TurnMemory {
  lastDetail?: (typeof detailTopics)[number];
  lastOfferIds?: string[];
  kitchenCheck?: boolean;
  greeted?: boolean;
  addonOffered?: boolean;
  pendingSide?: string;
  heat?: "spicy" | "mild";
  course?: "main" | "snack";
  menuFocus?: string[];
  excludedKeys?: string[];
  preference?: (typeof preferences)[number];
  texture?: (typeof textures)[number];
  replyStyle?: (typeof styles)[number];
  shownDishIds?: string[];
  rejectedDishIds?: string[];
  lastShownDishIds?: string[];
  preferFilling?: boolean;
  diet?: (typeof diets)[number];
  budgetPaise?: number;
  minPricePaise?: number;
  relaxedDishIds?: string[];
  partySize?: number;
  preferLight?: boolean;
  awaiting?: "party_size" | "snack_course";
  awaitingSnack?: boolean;
}

export type TurnOutcome = (typeof turnOutcomes)[number];

export function boundedMemory(input?: TurnMemory | null): TurnMemory {
  if (!input) return {};
  const { diet, budgetPaise, minPricePaise, partySize, preferLight, awaiting } =
    input;
  const ids = (values: string[], limit: number) =>
    values
      .filter((id) => typeof id === "string" && dishIdPattern.test(id))
      .slice(-limit);
  return {
    ...(typeof input.pendingSide === "string" &&
      dishIdPattern.test(input.pendingSide) && {
        pendingSide: input.pendingSide,
      }),
    ...(input.greeted === true && { greeted: true }),
    ...(input.addonOffered === true && { addonOffered: true }),
    ...(input.kitchenCheck === true && { kitchenCheck: true }),
    ...((input.heat === "spicy" || input.heat === "mild") && {
      heat: input.heat,
    }),
    ...((input.course === "main" || input.course === "snack") && {
      course: input.course,
    }),
    ...(Array.isArray(input.menuFocus) &&
      input.menuFocus.length > 0 &&
      input.menuFocus.length <= 8 &&
      input.menuFocus.every(
        (key) => typeof key === "string" && /^[a-f0-9]{32}$/u.test(key),
      ) && { menuFocus: input.menuFocus }),
    ...(Array.isArray(input.excludedKeys) &&
      input.excludedKeys.length > 0 &&
      input.excludedKeys.length <= 12 &&
      input.excludedKeys.every(
        (key) => typeof key === "string" && /^[a-f0-9]{32}$/u.test(key),
      ) && { excludedKeys: input.excludedKeys }),
    ...(input.preference &&
      preferences.includes(input.preference) && {
        preference: input.preference,
      }),
    ...(input.texture &&
      textures.includes(input.texture) && { texture: input.texture }),
    ...(input.replyStyle &&
      styles.includes(input.replyStyle) && { replyStyle: input.replyStyle }),
    ...(typeof input.preferFilling === "boolean" && {
      preferFilling: input.preferFilling,
    }),
    ...(Array.isArray(input.shownDishIds) && {
      shownDishIds: ids(input.shownDishIds, 20),
    }),
    ...(Array.isArray(input.rejectedDishIds) && {
      rejectedDishIds: ids(input.rejectedDishIds, 20),
    }),
    ...(input.lastDetail &&
      detailTopics.includes(input.lastDetail) && {
        lastDetail: input.lastDetail,
      }),
    ...(Array.isArray(input.lastOfferIds) && {
      lastOfferIds: ids(input.lastOfferIds, 2),
    }),
    ...(Array.isArray(input.lastShownDishIds) && {
      lastShownDishIds: ids(input.lastShownDishIds, 3),
    }),
    ...(diet && diets.includes(diet) && { diet }),
    ...(budgetPaise != null &&
      Number.isSafeInteger(budgetPaise) &&
      budgetPaise >= 0 && { budgetPaise }),
    ...(minPricePaise != null &&
      Number.isSafeInteger(minPricePaise) &&
      minPricePaise >= 0 && { minPricePaise }),
    ...(Array.isArray(input.relaxedDishIds) &&
      input.relaxedDishIds.length > 0 && {
        relaxedDishIds: ids(input.relaxedDishIds, 2),
      }),
    ...(partySize != null &&
      Number.isInteger(partySize) &&
      partySize >= 1 &&
      partySize <= 24 && { partySize }),
    ...(awaiting === "party_size" && { awaiting }),
    ...((input.awaitingSnack === true || awaiting === "snack_course") && {
      awaitingSnack: true,
    }),
    ...(typeof preferLight === "boolean" && { preferLight }),
  };
}

export async function textReply(input: {
  qrCode: string;
  session: string;
  turnId: string;
  locale: Locale;
  question: string;
  memory: TurnMemory;
}): Promise<{
  reply: ChatReply;
  outcome: TurnOutcome;
  memory: TurnMemory;
  askedDishId: string | null;
} | null> {
  const workload = process.env.RECOMMENDATION_WORKLOAD_TOKEN;
  if (!workload || !isFeatureEnabled("text_chat_enabled")) return null;
  const { session, ...body } = input;
  let response: Response;
  try {
    response = await fetch(
      new URL(
        "/internal/text-turn",
        process.env.RECOMMENDATION_AI_ORIGIN || "http://127.0.0.1:3002",
      ),
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-recommendation-token": workload,
          "x-guest-session": session,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_500),
        redirect: "error",
      },
    );
  } catch {
    return null;
  }
  if (response.status === 429)
    throw new HttpException(
      tokenAllowanceMessage,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  if (!response.ok) return null;
  try {
    const result: ChatReply & {
      outcome: TurnOutcome;
      memory: TurnMemory;
      askedDishId?: unknown;
    } = await response.json();
    if (
      !turnOutcomes.includes(result.outcome) ||
      typeof result.reply !== "string"
    )
      return null;
    return {
      reply: {
        reply: result.reply,
        ...(result.outcome === "recommendation" &&
          Array.isArray(result.cards) && { cards: result.cards }),
      },
      outcome: result.outcome,
      memory: boundedMemory(result.memory),
      askedDishId:
        typeof result.askedDishId === "string" ? result.askedDishId : null,
    };
  } catch {
    return null;
  }
}
