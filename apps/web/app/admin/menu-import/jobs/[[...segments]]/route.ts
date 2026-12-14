import { importRequest } from "../../request";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ segments?: string[] }> },
) {
  const origin = request.headers.get("origin");
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || URL.parse(origin)?.host !== host)
    return new Response(null, { status: 403 });

  const [id, action, extra] = (await params).segments ?? [];
  if (
    extra ||
    (id &&
      (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) ||
        (action !== "apply" && action !== "retry")))
  )
    return new Response(null, { status: 404 });

  const contentType = request.headers.get("content-type");
  const result = await importRequest(id ? `/${id}/${action}` : "", {
    method: "POST",
    ...(contentType && { headers: { "Content-Type": contentType } }),
    ...(request.body && { body: request.body, duplex: "half" }),
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(30000)]),
  });
  return new Response(result.body, {
    status: result.status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
    },
  });
}
