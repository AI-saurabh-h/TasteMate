import { apiOrigin, qrCodePattern } from "../../../menu/guest-data";
import type { components } from "../../../../../../packages/contracts/generated/api";
import type { MenuQrStatus } from "../../menu-qr/request";
import { sessionToken } from "../../session";

export async function POST(request: Request) {
  const previewToken = process.env.VOICE_PREVIEW_TOKEN;
  if (!previewToken) return new Response(null, { status: 404 });
  const origin = request.headers.get("origin");
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || URL.parse(origin)?.host !== host)
    return new Response(null, { status: 403 });
  const session = await sessionToken();
  if (!session) return new Response(null, { status: 401 });

  const read = (path: string) =>
    fetch(new URL(path, apiOrigin()), {
      headers: { Authorization: `Bearer ${session}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    }).catch(() => null);
  const [scope, subscription] = await Promise.all([
    read("/v1/menu-qr"),
    read("/v1/pilot-billing"),
  ]);
  if (!scope?.ok || !subscription?.ok)
    return new Response(null, {
      status: scope?.status === 401 || subscription?.status === 401 ? 401 : 503,
    });
  const account: components["schemas"]["PilotBilling"] | null =
    await subscription.json().catch(() => null);
  if (!account) return new Response(null, { status: 503 });
  if (account.aiPaused) return new Response(null, { status: 403 });
  const allowance = account.tokenUsage;
  if (
    allowance.textTokens + allowance.voiceTokens + allowance.reservedTokens >=
    allowance.limit
  )
    return new Response(null, { status: 429 });
  const status: MenuQrStatus | null = await scope.json().catch(() => null);
  const code = status?.qr?.code;
  if (!request.body) return new Response(null, { status: 400 });
  const contentType = request.headers.get("content-type") ?? "";
  const limit = contentType.startsWith("text/plain") ? 4000 : 2_000_000;
  if (Number(request.headers.get("content-length")) > limit)
    return new Response(null, { status: 413 });

  const language =
    new URL(request.url).searchParams.get("language") === "en-IN"
      ? "en-IN"
      : "mr-IN";
  const aiOrigin = process.env.AI_ORIGIN || "http://127.0.0.1:3002";
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(35000)]);
  const options = {
    method: "POST",
    headers: {
      "Content-Type": contentType,
      "x-voice-preview-token": previewToken,
      ...(code && qrCodePattern.test(code) && { "x-voice-preview-qr": code }),
    },
    body: request.body,
    duplex: "half",
    cache: "no-store",
    signal,
  } as const;
  const result = await fetch(
    new URL(`/internal/voice-preview/turn?language=${language}`, aiOrigin),
    options,
  ).catch(() => null);
  return new Response(result?.body ?? null, {
    status: result?.status ?? 502,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
    },
  });
}
