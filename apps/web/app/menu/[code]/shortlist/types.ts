import type { components } from "../../../../../../packages/contracts/generated/api";

export type GuestShortlist = components["schemas"]["GuestShortlist"];
export type WaiterShortlist = components["schemas"]["WaiterShortlist"];
export type SaveShortlist = components["schemas"]["SaveShortlist"];
export type ShortlistItem = components["schemas"]["ShortlistItemInput"];

export function pickedItems(
  list: Pick<GuestShortlist, "items">,
): ShortlistItem[] {
  return list.items.map(({ dishId, quantity, extras }) => ({
    dishId,
    quantity,
    extras: extras.map(({ extraId, quantity }) => ({ extraId, quantity })),
  }));
}
