import { identityUrl, sessionToken } from "../../session";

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

  const scope = await fetch(identityUrl("scope"), {
    headers: { Authorization: `Bearer ${session}` },
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  if (!scope?.ok)
    return new Response(null, { status: scope?.status === 401 ? 401 : 503 });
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
