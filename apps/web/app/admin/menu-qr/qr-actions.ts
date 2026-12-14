"use server";

import { revalidatePath } from "next/cache";
import { invalidateGuestQr } from "../../menu/guest-data";
import { qrRequest } from "./request";

export async function issueQr(currentCode: string | null) {
  const response = await qrRequest("POST", currentCode);
  if (response?.ok) {
    if (currentCode) invalidateGuestQr(currentCode);
    revalidatePath("/admin/menu-qr");
    return currentCode ? "New QR code created." : "QR code created.";
  }
  if (response?.status === 409)
    return "The QR code changed. Refresh before trying again.";
  return "The QR code could not be created. Try again.";
}
