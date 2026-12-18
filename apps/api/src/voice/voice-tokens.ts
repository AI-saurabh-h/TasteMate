import { randomUUID, createHmac } from "node:crypto";
import { UnauthorizedException } from "@nestjs/common";
import { sameSecret, signingKey } from "./voice-config";
import type { VoiceScope } from "./voice-policy.store";

export interface VoiceClaims extends VoiceScope {
  audience: "voice-pass" | "voice-lease";
  id: string;
  code: string;
  session: string;
  browser: string;
  network: string;
  revision: number;
  platformRevision: number;
  guestExpires: number;
  started?: number;
  mode: "mock" | "sarvam";
  expires: number;
}

export function voiceId() {
  return randomUUID();
}

export function signVoice(claims: VoiceClaims) {
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${body}.${mac(body)}`;
}

function mac(body: string) {
  return createHmac("sha256", signingKey())
    .update("tastemate.voice.v1.")
    .update(body)
    .digest("base64url");
}

export function readVoice(
  token: string,
  audience: VoiceClaims["audience"],
  at?: number,
) {
  const [body, signature, extra] = token.split(".");
  if (
    !body ||
    !signature ||
    extra !== undefined ||
    !sameSecret(mac(body), signature)
  )
    throw new UnauthorizedException("The voice pass or lease is invalid.");
  const claims = JSON.parse(
    Buffer.from(body, "base64url").toString(),
  ) as VoiceClaims;
  if (
    claims.audience !== audience ||
    (at !== undefined && claims.expires <= at)
  )
    throw new UnauthorizedException("The voice pass or lease has expired.");
  return claims;
}
