import { apiOrigin, qrCodePattern } from "../../../../guest-data";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ code: string; id: string; part: string }> },
) {
  const { code, id, part } = await params;
  if (
    !qrCodePattern.test(code) ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) ||
    (part !== "display" && part !== "poster")
  ) {
    return new Response(null, { status: 404 });
  }
  const response = await fetch(
    new URL(`/v1/public/qr/${code}/media/${id}/${part}`, apiOrigin()),
    {
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    },
  ).catch(() => null);
  if (!response?.ok)
    return new Response(null, { status: response?.status ?? 502 });
  const headers = new Headers({
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  for (const name of ["content-type", "content-length"]) {
    const value = response.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (headers.get("content-type") === "video/mp4") {
    headers.set("Accept-Ranges", "bytes");
    const range = request.headers.get("range");
    if (range) {
      const bytes = await response.arrayBuffer();
      const length = bytes.byteLength;
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      const start = match?.[1]
        ? Number(match[1])
        : Math.max(0, length - Number(match?.[2]));
      const end =
        match?.[1] && match[2]
          ? Math.min(Number(match[2]), length - 1)
          : length - 1;
      if (
        !match ||
        (!match[1] && !match[2]) ||
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start > end ||
        start >= length
      ) {
        headers.delete("content-length");
        headers.set("Content-Range", `bytes */${length}`);
        return new Response(null, { status: 416, headers });
      }
      headers.set("Content-Range", `bytes ${start}-${end}/${length}`);
      headers.set("Content-Length", String(end - start + 1));
      return new Response(bytes.slice(start, end + 1), {
        status: 206,
        headers,
      });
    }
  }
  return new Response(response.body, { headers });
}
