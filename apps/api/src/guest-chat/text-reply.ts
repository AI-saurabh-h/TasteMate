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

export interface TurnMemory {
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

export type TurnOutcome = (typeof turnOutcomes)[number];

export function boundedMemory(input?: TurnMemory | null): TurnMemory {
  if (!input) return {};
  const { diet, budgetPaise, partySize, preferLight, awaiting } = input;
  const ids = (values: string[], limit: number) =>
    values
      .filter((id) => typeof id === "string" && dishIdPattern.test(id))
      .slice(-limit);
  return {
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
