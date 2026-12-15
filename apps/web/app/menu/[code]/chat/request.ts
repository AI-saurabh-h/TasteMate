import { cookies } from "next/headers";
import type { components } from "../../../../../../packages/contracts/generated/api";
import { apiOrigin, qrCodePattern } from "../../guest-data";

export type GuestSession = components["schemas"]["GuestSessionStatus"];
export type StartedGuestSession = components["schemas"]["StartedGuestSession"];
export type GuestChatReply = components["schemas"]["ChatReply"];
export const sessionCookie = "tastemate_guest_session";
export const reviewCookie = "tastemate_review_receipt";

export async function chatRequest(
  code: string,
  suffix = "",
  method: "GET" | "POST" | "PUT" | "DELETE" = "GET",
  input?: object,
) {
  if (!qrCodePattern.test(code)) return new Response(null, { status: 404 });
  const jar = await cookies();
  const token = jar.get(sessionCookie)?.value;
  const receipt = jar.get(reviewCookie)?.value;
  return fetch(new URL(`/v1/guest/sessions/${code}${suffix}`, apiOrigin()), {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token && { "x-guest-session": token }),
      ...(receipt && { "x-guest-review": receipt }),
    },
    body: input ? JSON.stringify(input) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(suffix === "/turn" ? 13_000 : 5000),
  }).catch(() => new Response(null, { status: 503 }));
}

export const cookieScope = (code: string) => ({
  path: `/menu/${code}`,
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
});
