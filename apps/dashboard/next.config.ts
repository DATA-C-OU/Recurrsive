import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",

  /** Disable the X-Powered-By header for security. */
  poweredByHeader: false,

  turbopack: {
    root: path.join(__dirname, "../.."),
  },

  /** Tree-shake large icon libraries for smaller bundles. */
  experimental: {
    optimizePackageImports: ["lucide-react"],
  },

  /** Former duplicate pages: /insights was the findings list, /executive the overview, /invites a tab of /users. */
  async redirects() {
    return [
      { source: "/invites", destination: "/users", permanent: false },
      { source: "/insights", destination: "/findings", permanent: false },
      { source: "/insights/:id", destination: "/findings/:id", permanent: false },
      { source: "/executive", destination: "/", permanent: false },
    ];
  },

  /**
   * Security and caching headers. The Content-Security-Policy is set per
   * response in `src/proxy.ts` (it carries a nonce).
   */
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
      {
        // Once reached over https, a browser comes back over https for a year. Sent only when the proxy in front
        // says the request was https, and for this host alone: other hosts of the domain are not this product's to decide.
        source: "/(.*)",
        has: [{ type: "header", key: "x-forwarded-proto", value: "https" }],
        headers: [{ key: "Strict-Transport-Security", value: "max-age=31536000" }],
      },
      {
        source: "/_next/static/(.*)",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ];
  },

  /**
   * API proxy is handled by the catch-all route at
   * /api/v1/[...path]/route.ts which reads INTERNAL_API_URL at runtime.
   * This replaces the previous rewrites() approach which baked the
   * destination URL at build time (incompatible with Docker standalone).
   */
};

export default nextConfig;
