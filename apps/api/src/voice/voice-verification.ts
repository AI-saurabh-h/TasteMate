import {
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { turnstileAction } from "./voice-config";

@Injectable()
export class VoiceVerification {
  async provider() {
    const token = process.env.VOICE_WORKLOAD_TOKEN;
    if (!token)
      throw new ServiceUnavailableException(
        "Voice is temporarily unavailable.",
      );
    try {
      const url = new URL(
        "/internal/voice/readiness",
        process.env.VOICE_AI_ORIGIN || "http://127.0.0.1:3002",
      );
      const reply = await fetch(url, {
        headers: { "x-voice-workload-token": token },
        redirect: "error",
        signal: AbortSignal.timeout(2000),
      });
      const result: { mode?: string } | null = reply.ok
        ? await reply.json()
        : null;
      if (result?.mode === "mock" || result?.mode === "sarvam")
        return result.mode;
    } catch {
      // A failed readiness call never opens the provider route.
    }
    throw new ServiceUnavailableException("Voice is temporarily unavailable.");
  }

  async challenge(token: string, mode: "mock" | "sarvam") {
    if (process.env.VOICE_TURNSTILE_MODE === "mock") {
      if (mode === "mock" && token === "phase15-test-challenge") return;
      throw new ForbiddenException("Voice verification failed. Try text chat.");
    }
    const secret = process.env.VOICE_TURNSTILE_SECRET;
    const hostname = process.env.VOICE_TURNSTILE_HOSTNAME;
    if (!secret || !hostname)
      throw new ServiceUnavailableException(
        "Voice verification is unavailable.",
      );
    let result: {
      success?: boolean;
      hostname?: string;
      action?: string;
    } | null;
    try {
      const reply = await fetch(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        {
          body: new URLSearchParams({
            secret,
            response: token,
            idempotency_key: randomUUID(),
          }),
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(3000),
        },
      );
      result = reply.ok ? await reply.json() : null;
    } catch {
      throw new ServiceUnavailableException(
        "Voice verification is temporarily unavailable.",
      );
    }
    if (
      result?.success !== true ||
      result.hostname !== hostname ||
      result.action !== turnstileAction
    )
      throw new ForbiddenException("Voice verification failed. Try text chat.");
  }
}
