import { fileURLToPath } from "node:url";

// The private preview proxy may forward a different host to the dev server.
const previewHost =
  process.env.NODE_ENV === "development"
    ? process.env.CODEX_PREVIEW_HOST?.trim()
    : undefined;

/** @type {import('next').NextConfig} */
const config = {
  ...(previewHost &&
    /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(previewHost) && {
      allowedDevOrigins: [previewHost],
      experimental: { serverActions: { allowedOrigins: [previewHost] } },
    }),
  ...(process.env.TASTEMATE_STANDALONE === "true" && {
    output: "standalone",
    outputFileTracingRoot: fileURLToPath(new URL("../../", import.meta.url)),
  }),
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "same-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), geolocation=(), microphone=(self)",
          },
        ],
      },
    ];
  },
};

export default config;
