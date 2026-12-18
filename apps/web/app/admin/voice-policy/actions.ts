"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { voicePolicyRequest } from "./request";

export async function updateVoicePolicy(
  revision: number,
  _message: string,
  form: FormData,
) {
  const minute = (name: string) => {
    const value = form.get(name);
    if (value === "") return null;
    if (
      typeof value !== "string" ||
      !/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(value)
    )
      return undefined;
    const [hour, part] = value.split(":").map(Number);
    return hour * 60 + part;
  };
  const opensMinute = minute("from");
  const closesMinute = minute("to");
  const hourlyStarts = Number(form.get("hourlyStarts"));
  if (
    opensMinute === undefined ||
    closesMinute === undefined ||
    (opensMinute === null) !== (closesMinute === null) ||
    (opensMinute !== null && opensMinute === closesMinute) ||
    !Number.isSafeInteger(hourlyStarts) ||
    hourlyStarts < 1
  )
    return "Use a valid hourly cap and either both times or neither.";

  const response = await voicePolicyRequest({
    revision,
    opensMinute,
    closesMinute,
    hourlyStarts,
    paused: form.get("paused") === "true",
  });
  if (response.status === 401) redirect("/admin/login");
  if (response.status === 409) {
    revalidatePath("/admin/voice-policy");
    return "Settings changed. Review the current values and try again.";
  }
  if (!response.ok) return "Voice settings could not be saved.";
  revalidatePath("/admin/voice-policy");
  return "Voice settings saved.";
}
