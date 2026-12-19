import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";

export async function checkGuestRelease(origin, code, requireBrowseOnly = true) {
  const base = new URL(origin);
  if (
    base.username ||
    base.password ||
    (base.protocol !== "https:" && base.hostname !== "127.0.0.1") ||
    !/^[A-Za-z0-9_-]{16}$/.test(code)
  ) {
    throw new Error("Provide the HTTPS release origin and a synthetic menu code.");
  }
  const headers = [
    ["x-content-type-options", "nosniff"],
    ["x-frame-options", "DENY"],
  ];
  for (const path of ["/api/health", "/admin/login", `/menu/${code}?locale=mr`]) {
    const started = performance.now();
    const response = await fetch(new URL(path, base), {
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok || headers.some(([key, value]) => response.headers.get(key) !== value))
      throw new Error("Synthetic health check or security header check failed.");
    if (path === "/api/health") {
      if ((await response.json()).status !== "ok") throw new Error("Web health response is invalid.");
    } else if (path.startsWith("/menu/")) {
      const body = await response.text();
      if (!body.includes("<html") || !body.includes('<main lang="mr"') ||
        (requireBrowseOnly && body.includes(`/menu/${code}/chat?locale=mr`)))
        throw new Error("Synthetic localized menu or browse-only check failed.");
    } else {
      await response.body?.cancel();
    }
    console.log(JSON.stringify({
      check: path.startsWith("/menu/") ? "guest_menu" : path === "/api/health" ? "web_health" : "admin_login",
      status: response.status,
      ms: Math.round(performance.now() - started),
    }));
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    await checkGuestRelease(process.env.RELEASE_ORIGIN, process.env.SYNTHETIC_MENU_CODE);
  } catch {
    console.error("Release synthetic check failed.");
    process.exitCode = 1;
  }
}
