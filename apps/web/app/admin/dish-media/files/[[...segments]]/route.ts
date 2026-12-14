import { mediaRequest } from "../../request";

type Context = { params: Promise<{ segments?: string[] }> };

async function proxy(request: Request, { params }: Context) {
  const [id, action, extra] = (await params).segments ?? [];
  const method = request.method;
  const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  const validId = id && uuid.test(id);
  if (method !== "GET") {
    const host =
      request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    const origin = request.headers.get("origin");
    if (!origin || URL.parse(origin)?.host !== host)
      return new Response(null, { status: 403 });
  }

  const validGet =
    method === "GET" &&
    (!id || (validId && (action === "display" || action === "poster")));
  const validPost =
    method === "POST" && (!id || (validId && action === "approve"));
  const validDelete = method === "DELETE" && validId && !action;
  if (extra || !(validGet || validPost || validDelete))
    return new Response(null, { status: 404 });

  const approved =
    method === "GET" &&
    new URL(request.url).searchParams.get("view") === "approved";
  const path = id
    ? `/${id}${action ? `/${action}` : ""}${approved ? "?view=approved" : ""}`
    : "";
  const contentType = request.headers.get("content-type");
  const result = await mediaRequest(path, {
    method,
    ...(contentType && { headers: { "Content-Type": contentType } }),
    ...(method === "POST" &&
      request.body && { body: request.body, duplex: "half" }),
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(90000)]),
  });
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  const responseType = result.headers.get("content-type");
  if (responseType) headers.set("Content-Type", responseType);
  return new Response(result.body, { status: result.status, headers });
}

export const GET = proxy;
export const POST = proxy;
export const DELETE = proxy;
