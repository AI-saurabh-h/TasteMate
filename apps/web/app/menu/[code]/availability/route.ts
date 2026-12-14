import { apiOrigin, qrCodePattern } from "../../guest-data";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ code: string }> },
) {
  const { code } = await params;
  if (!qrCodePattern.test(code)) return new Response(null, { status: 404 });
  const upstream = await fetch(
    new URL(`/v1/public/qr/${code}/availability`, apiOrigin()),
    {
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    },
  ).catch(() => null);
  return new Response(upstream?.body ?? null, {
    status: upstream?.status ?? 503,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json",
    },
  });
}
