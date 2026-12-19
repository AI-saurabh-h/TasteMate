"use server";

import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { cookies, headers } from "next/headers";
import type { components } from "../../../../../../packages/contracts/generated/api";
import { apiOrigin, qrCodePattern } from "../../guest-data";
import { sessionCookie } from "./request";

export async function requestVoicePass(code: string, challenge: string) {
  const workload = process.env.VOICE_WEB_TOKEN;
  if (process.env.VOICE_ENABLED !== "true" || !workload) return { status: 403 };
  if (!qrCodePattern.test(code) || !challenge || challenge.length > 2048)
    return { status: 400 };
  const jar = await cookies();
  const guest = jar.get(sessionCookie)?.value;
  if (!guest) return { status: 404 };

  const cookieName = "tastemate_voice_browser";
  const browser = jar.get(cookieName)?.value ?? randomUUID();
  jar.set(cookieName, browser, {
    path: "/menu",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 4 * 60 * 60,
  });
  const trustedHeader = process.env.VOICE_TRUSTED_IP_HEADER;
  const address = trustedHeader
    ? ((await headers()).get(trustedHeader) ?? "")
    : "";
  const response = await fetch(
    new URL(`/v1/guest/sessions/${code}/voice-pass`, apiOrigin()),
    {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(9000),
      headers: {
        "Content-Type": "application/json",
        "x-guest-session": guest,
        "x-voice-web-token": workload,
        "x-voice-browser": browser,
        ...(isIP(address) && { "x-voice-client-ip": address }),
      },
      body: JSON.stringify({ challenge }),
    },
  ).catch(() => new Response(null, { status: 503 }));
  if (!response.ok) return { status: response.status };
  const pass: components["schemas"]["VoicePass"] = await response.json();
  return { status: 200, pass };
}
