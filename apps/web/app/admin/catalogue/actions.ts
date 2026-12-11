"use server";

import { catalogueRequest } from "./request";
import type { DraftUpdate, SavedDraft } from "./types";

export async function saveDraft(input: DraftUpdate) {
  const response = await catalogueRequest("PUT", input);
  if (response?.ok) {
    const saved: SavedDraft = await response.json();
    return { revision: saved.outletRevision };
  }
  if (response?.status === 409) {
    return {
      conflict: true,
      message:
        "The outlet or chain draft changed. Reload the latest draft before saving.",
    };
  }
  if (response?.status === 400) {
    const { message } = await response.json();
    return {
      message:
        typeof message === "string"
          ? message
          : "Check names, categories and prices, then try again.",
    };
  }
  return {
    message: "The draft service is temporarily unavailable. Try again.",
  };
}
