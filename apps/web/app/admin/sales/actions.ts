"use server";

import { revalidatePath } from "next/cache";
import { salesError, salesRequest, type SalesImport } from "./request";

export async function uploadSales(_previous: string, input: FormData) {
  const file = input.get("file");
  if (!(file instanceof File) || !file.size) return "Choose a sales CSV.";
  if (file.size > 512 * 1024) return "Choose a CSV of at most 512 KB.";
  const body = new FormData();
  body.set("file", file);
  const response = await salesRequest("/imports", { method: "POST", body });
  if (!response?.ok) return salesError(response);
  const job: SalesImport = await response.json();
  revalidatePath("/admin/sales");
  if (job.state === "applied") return "This file was already reconciled.";
  return job.deliveryPending
    ? "File saved. Use Retry delivery when the worker is available."
    : "File queued for reconciliation.";
}

export async function retrySales(_previous: string, input: FormData) {
  const id = input.get("id");
  if (typeof id !== "string" || !/^[\da-f-]{36}$/i.test(id))
    return "Choose a sales import.";
  const response = await salesRequest(`/imports/${id}/retry`, {
    method: "POST",
  });
  if (!response?.ok) return salesError(response);
  const job: SalesImport = await response.json();
  revalidatePath("/admin/sales");
  return job.deliveryPending
    ? "The worker is unavailable. Try delivery again later."
    : job.state === "queued"
      ? "Delivery retried."
      : "This import already finished.";
}

export async function saveSalesMapping(_previous: string, input: FormData) {
  const posItemId = input.get("posItemId");
  const dishId = input.get("dishId");
  if (typeof posItemId !== "string" || typeof dishId !== "string")
    return "Choose a POS item and a dish.";
  const response = await salesRequest("/mapping", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ posItemId, dishId: dishId || null }),
  });
  if (!response?.ok) return salesError(response);
  revalidatePath("/admin/sales");
  return dishId ? "Mapping saved." : "Mapping removed.";
}
