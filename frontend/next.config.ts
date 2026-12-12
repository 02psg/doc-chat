import type { NextConfig } from "next";

const apiUrl = process.env.API_URL ?? "http://localhost:4000";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // A first answer on a cold or CPU-only model can take well over the default proxy timeout.
  // Uploads are proxied too; the default 10 MB body buffer stalled larger PDFs.
  experimental: {
    proxyTimeout: 300_000,
    proxyClientMaxBodySize: "30mb",
  },
  // Same-origin API so the session cookie never has to cross sites.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${apiUrl}/api/:path*` }];
  },
};

export default nextConfig;
