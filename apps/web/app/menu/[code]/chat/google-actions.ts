"use server";
import { cookies } from "next/headers";
import { createHash } from "node:crypto";
import { chatRequest, sessionCookie, type GuestChatReply } from "./request";
import { getGuestMenu, qrCodePattern } from "../../guest-data";
import { googleProvider, question } from "./google-provider";

const attempts = new Map<string, number[]>();
async function admit(code: string, live: boolean) {
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.VOICE_ENABLED !== "true" ||
    process.env.GOOGLE_VOICE_TRIAL !== "true" ||
    !qrCodePattern.test(code)
  )
    return false;
  const session = (await cookies()).get(sessionCookie)?.value;
  if (!session || !(await chatRequest(code)).ok) return false;
  const menu = await getGuestMenu(code, "en");
  if (
    menu.state !== "live" ||
    !menu.data.menu?.dishes.length ||
    !menu.data.menu.dishes.every((d) => d.profile.recommendation?.demo)
  )
    return false;
  const now = Date.now();
  for (const [id, times] of attempts)
    if (times[times.length - 1] < now - 60000) attempts.delete(id);
  const id = createHash("sha256")
    .update(session + String(live))
    .digest("hex");
  const times = (attempts.get(id) || []).filter((t) => t > now - 60000);
  if (times.length >= (live ? 3 : 10) || attempts.size >= 256) return false;
  attempts.set(id, [...times, now]);
  return true;
}

export async function startGoogleLive(code: string) {
  if (!(await admit(code, true))) return null;
  return googleProvider()
    .connect()
    .catch(() => null);
}

export async function googleTurn(
  code: string,
  input: FormData | { text: string; locale: string },
) {
  if (!(await admit(code, false))) return { status: 403 };
  const provider = googleProvider();
  const flash = input instanceof FormData;
  let turn;
  try {
    if (flash) {
      const file = input.get("pcm");
      if (
        !(file instanceof Blob) ||
        file.size < 3200 ||
        file.size > 480000 ||
        file.size % 2
      )
        return { status: 400 };
      turn = await provider.recognize(await file.arrayBuffer());
    } else turn = question(input);
  } catch {
    return { status: 422 };
  }
  const response = await chatRequest(code, "/turn", "POST", {
    message: turn.text,
    replyLocale: turn.locale,
  });
  if (!response.ok) return { status: response.status };
  const { reply, cards }: GuestChatReply = await response.json();
  const audio = flash
    ? await provider.speak(reply, turn.locale).catch(() => undefined)
    : undefined;
  return { status: 200, reply, cards, audio, ...turn };
}
