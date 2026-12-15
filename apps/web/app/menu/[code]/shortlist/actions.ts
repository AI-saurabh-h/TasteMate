"use server";

import { chatRequest } from "../chat/request";
import {
  pickedItems,
  type GuestShortlist,
  type SaveShortlist,
  type WaiterShortlist,
} from "./types";

export async function loadShortlist(code: string) {
  const response = await chatRequest(code, "/shortlist");
  const list: GuestShortlist | null = response.ok
    ? await response.json()
    : null;
  return { status: response.status, list };
}

export async function saveShortlist(code: string, input: SaveShortlist) {
  const response = await chatRequest(code, "/shortlist", "PUT", input);
  const list: GuestShortlist | null = response.ok
    ? await response.json()
    : null;
  return { status: response.status, list };
}

export async function saveRecommendedDish(
  code: string,
  dishId: string,
  quantity: number,
) {
  const current = await loadShortlist(code);
  if (!current.list) return { status: current.status };
  const items = pickedItems(current.list);
  const existing = items.find((item) => item.dishId === dishId);
  if (existing && existing.quantity >= quantity) return { status: 200 };
  if (existing) existing.quantity = quantity;
  else items.push({ dishId, quantity, extras: [] });
  const result = await saveShortlist(code, {
    revision: current.list.revision,
    items,
    kitchenConfirmation: current.list.kitchenConfirmation,
  });
  return { status: result.status };
}

export async function leaveFeedback(code: string, helpful: boolean) {
  const response = await chatRequest(code, "/feedback", "POST", { helpful });
  return { status: response.status };
}

export async function refreshWaiter(code: string) {
  const response = await chatRequest(code, "/waiter-view");
  const list: WaiterShortlist | null = response.ok
    ? await response.json()
    : null;
  return { status: response.status, list };
}
