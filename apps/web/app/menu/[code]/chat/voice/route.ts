import { cookies } from "next/headers";
import { qrCodePattern } from "../../../guest-data";
import { sessionCookie } from "../request";

const noStore = { "Cache-Control": "no-store" };
const audioTypes = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/ogg",
  "audio/wav",
]);

function empty(status: number) {
  return new Response(null, { status, headers: noStore });
}

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) return false;
  try {
    return (
      new URL(origin).host === host &&
      request.headers.get("sec-fetch-site") !== "cross-site"
    );
  } catch {
    return false;
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ code: string }> },
) {
  const token = process.env.VOICE_WORKLOAD_TOKEN;
  const { code } = await params;
  if (
    process.env.VOICE_ENABLED !== "true" ||
    !token ||
    !qrCodePattern.test(code)
  )
    return empty(404);
  if (!sameOrigin(request)) return empty(403);
  const guest = (await cookies()).get(sessionCookie)?.value;
  if (!guest) return empty(404);

  const contentType = request.headers.get("content-type") ?? "";
  const kind = contentType.split(";", 1)[0].toLowerCase();
  const control = kind === "application/json";
  if (!control && !audioTypes.has(kind)) return empty(415);
  const limit = control ? 8_000 : 2_000_000;
  if (Number(request.headers.get("content-length")) > limit) return empty(413);

  if (!request.body) return empty(400);
  const upstream = new URL(
    `/internal/live-voice/${code}/${control ? "control" : "turn"}`,
    process.env.AI_ORIGIN || "http://127.0.0.1:3002",
  );
  const headers = new Headers({
    "content-type": kind,
    "x-voice-workload-token": token,
    "x-guest-session": guest,
  });
  if (!control)
    for (const name of [
      "x-voice-lease",
      "x-voice-connection",
      "x-voice-turn",
    ]) {
      const value = request.headers.get(name);
      if (!value || value.length > 2044) return empty(400);
      headers.set(name, value);
    }
  let sent = 0;
  let tooLarge = false;
  const body = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        sent += chunk.byteLength;
        if (sent > limit) {
          tooLarge = true;
          controller.error(new Error("Voice request too large."));
        } else controller.enqueue(chunk);
      },
    }),
  );
  const options: RequestInit & { duplex: "half" } = {
    method: "POST",
    headers,
    body,
    duplex: "half",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any([
      request.signal,
      AbortSignal.timeout(control ? 6000 : 34_000),
    ]),
  };
  try {
    const result = await fetch(upstream, options);
    if (!result.ok || result.status === 204) {
      await result.body?.cancel();
      return empty(result.status);
    }
    return new Response(result.body, {
      headers: { ...noStore, "Content-Type": "application/json" },
    });
  } catch {
    return empty(tooLarge ? 413 : 503);
  }
}
