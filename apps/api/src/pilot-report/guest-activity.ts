import { Logger } from "@nestjs/common";
import type { IdentityStore } from "../identity/identity.store";

type Activity =
  | { kind: "asked" | "recommended" | "saved"; dish_id: string }
  | { kind: "helpful" | "unhelpful" };

const logger = new Logger("GuestActivity");

export function replyActivity(
  asked: string | null | undefined,
  dishes: string[],
): Activity[] {
  return [
    ...(asked ? [{ kind: "asked" as const, dish_id: asked }] : []),
    ...dishes
      .filter((dishId) => dishId !== asked)
      .map((dish_id) => ({ kind: "recommended" as const, dish_id })),
  ];
}

export async function recordGuestActivity(
  identity: IdentityStore,
  code: string,
  occurrence: string,
  entries: Activity[],
) {
  if (!entries.length) return;
  try {
    await (
      await identity.database()
    ).query("SELECT reporting.record_guest_activity($1,$2,$3)", [
      code,
      occurrence,
      JSON.stringify(entries),
    ]);
  } catch {
    logger.warn("guest_activity_unavailable");
  }
}
