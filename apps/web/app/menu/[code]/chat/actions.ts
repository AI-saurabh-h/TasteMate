"use server";

import { cookies } from "next/headers";
import { type MenuLocale, qrCodePattern } from "../../guest-data";
import {
  chatRequest,
  cookieScope,
  type GuestChatReply,
  type GuestSession,
  reviewCookie,
  sessionCookie,
  type StartedGuestSession,
} from "./request";

export async function startChat(
  code: string,
  locale: MenuLocale,
  consent: boolean,
) {
  if (!qrCodePattern.test(code)) return { status: 404 };
  const jar = await cookies();
  if (jar.has(sessionCookie)) {
    const existing = await chatRequest(code);
    if (existing.ok) {
      const session: GuestSession = await existing.json();
      return { status: 200, session, hasReview: jar.has(reviewCookie) };
    }
    if (existing.status >= 500) return { status: existing.status };
  }
  if (consent && jar.has(reviewCookie)) return { status: 409 };
  const response = await chatRequest(code, "", "POST", {
    locale,
    notice: "v1",
    consent,
  });
  if (!response.ok) return { status: response.status };
  const { token, deletionToken, session }: StartedGuestSession =
    await response.json();
  jar.set(sessionCookie, token, {
    ...cookieScope(code),
    expires: new Date(session.expiresAt),
  });
  if (deletionToken)
    jar.set(reviewCookie, deletionToken, {
      ...cookieScope(code),
      maxAge: 14 * 24 * 60 * 60,
    });
  return { status: response.status, session, hasReview: jar.has(reviewCookie) };
}

export async function sendQuestion(code: string, message: string) {
  if (!message.trim() || message.length > 500) return { status: 400 };
  const response = await chatRequest(code, "/turn", "POST", { message });
  if (!response.ok) return { status: response.status };
  const { reply, cards }: GuestChatReply = await response.json();
  return { status: 200, reply, cards };
}

export async function endChat(code: string) {
  if (!qrCodePattern.test(code)) return { status: 404 };
  const response = await chatRequest(code, "", "DELETE");
  if (response.ok)
    (await cookies()).set(sessionCookie, "", {
      ...cookieScope(code),
      maxAge: 0,
    });
  return { status: response.status };
}

export async function eraseReview(code: string) {
  if (!qrCodePattern.test(code)) return { status: 404 };
  const response = await chatRequest(code, "/review", "DELETE");
  if (response.ok)
    (await cookies()).set(reviewCookie, "", {
      ...cookieScope(code),
      maxAge: 0,
    });
  return { status: response.status };
}
