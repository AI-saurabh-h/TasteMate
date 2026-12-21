import { dishIdPattern } from "../catalogue/catalogue.dto";
import { isFeatureEnabled } from "../feature-flags";
import type { Locale } from "../publication/publication.dto";
import type { ChatReply } from "./chat.dto";

const outcomes = [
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
export interface TurnMemory {
  preference?: (typeof preferences)[number];
  texture?: (typeof textures)[number];
  replyStyle?: (typeof styles)[number];
  shownDishIds?: string[];
  rejectedDishIds?: string[];
  lastShownDishIds?: string[];
  preferFilling?: boolean;
  diet?: (typeof diets)[number];
  budgetPaise?: number;
  partySize?: number;
  preferLight?: boolean;
  awaiting?: "party_size";
}

export type TurnOutcome = (typeof outcomes)[number];

export function boundedMemory(input?: TurnMemory | null): TurnMemory {
  if (!input) return {};
  const { diet, budgetPaise, partySize, preferLight, awaiting } = input;
  const ids = (values: string[], limit: number) =>
    values
      .filter((id) => typeof id === "string" && dishIdPattern.test(id))
      .slice(-limit);
  return {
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
    ...(Array.isArray(input.lastShownDishIds) && {
      lastShownDishIds: ids(input.lastShownDishIds, 3),
    }),
    ...(diet && diets.includes(diet) && { diet }),
    ...(budgetPaise != null &&
      Number.isSafeInteger(budgetPaise) &&
      budgetPaise >= 0 && { budgetPaise }),
    ...(partySize != null &&
      Number.isInteger(partySize) &&
      partySize >= 1 &&
      partySize <= 24 && { partySize }),
    ...(awaiting === "party_size" && { awaiting }),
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
} | null> {
  const workload = process.env.RECOMMENDATION_WORKLOAD_TOKEN;
  if (!workload || !isFeatureEnabled("text_chat_enabled")) return null;
  const { session, ...body } = input;
  try {
    const response = await fetch(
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
    if (!response.ok) return null;
    const result: ChatReply & { outcome: TurnOutcome; memory: TurnMemory } =
      await response.json();
    if (!outcomes.includes(result.outcome) || typeof result.reply !== "string")
      return null;
    return {
      reply: {
        reply: result.reply,
        ...(result.outcome === "recommendation" &&
          Array.isArray(result.cards) && { cards: result.cards }),
      },
      outcome: result.outcome,
      memory: boundedMemory(result.memory),
    };
  } catch {
    return null;
  }
}
