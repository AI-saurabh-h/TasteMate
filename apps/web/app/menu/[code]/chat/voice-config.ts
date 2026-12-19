export type GuestVoiceAccess =
  { mode: "mock" } | { mode: "managed"; siteKey: string };

export function configuredGuestVoice(): GuestVoiceAccess | undefined {
  if (
    process.env.VOICE_ENABLED !== "true" ||
    !process.env.VOICE_WORKLOAD_TOKEN ||
    !process.env.VOICE_WEB_TOKEN
  )
    return;

  if (process.env.VOICE_TURNSTILE_MODE === "mock") return { mode: "mock" };
  const siteKey = process.env.VOICE_TURNSTILE_SITE_KEY;
  if (siteKey) return { mode: "managed", siteKey };
}
