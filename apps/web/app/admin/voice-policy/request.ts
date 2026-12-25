import type { components } from "../../../../../packages/contracts/generated/api";
import { sessionToken } from "../session";

export type VoicePolicy = components["schemas"]["VoicePolicy"];
export type UpdateVoicePolicy = components["schemas"]["UpdateVoicePolicy"];

export async function voicePolicyRequest(input?: UpdateVoicePolicy) {
  const token = await sessionToken();
  if (!token) return new Response(null, { status: 401 });
  return fetch(
    new URL(
      "/v1/voice-policy",
      process.env.API_ORIGIN || "http://127.0.0.1:3001",
    ),
    {
      method: input ? "PUT" : "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: input ? JSON.stringify(input) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    },
  ).catch(() => new Response(null, { status: 503 }));
}
