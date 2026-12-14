"use server";

import { revalidatePath } from "next/cache";
import {
  publicationPath,
  publicationRequest,
  type LocaleDraft,
  type PublishMenu,
  type RestoreMenu,
} from "./request";

async function complete(response: Response | null, success: string) {
  if (response?.ok) {
    revalidatePath(publicationPath);
    return success;
  }
  const result = await response?.json().catch(() => null);
  return typeof result?.message === "string"
    ? result.message
    : "Could not save this change. Try again.";
}

export async function saveNames(
  input: LocaleDraft,
  _previous: string,
  form: FormData,
) {
  const names = [...form.entries()].flatMap(([field, value]) => {
    if (
      !field.startsWith("dish:") ||
      typeof value !== "string" ||
      !value.trim()
    )
      return [];
    return [{ dishId: field.slice(5), name: value.trim() }];
  });
  return complete(
    await publicationRequest("/locale", "PUT", { ...input, names }),
    "Translation draft saved.",
  );
}

export async function approveNames(input: LocaleDraft) {
  return complete(
    await publicationRequest("/locale/approve", "POST", input),
    "Translation approved.",
  );
}

export async function publishMenu(input: PublishMenu) {
  return complete(
    await publicationRequest("", "POST", input),
    "Menu published.",
  );
}

export async function restoreMenu(input: RestoreMenu) {
  return complete(
    await publicationRequest("/restore", "POST", input),
    "Earlier menu restored as a new version.",
  );
}
