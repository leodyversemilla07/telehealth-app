import path from "node:path"
import { fileURLToPath } from "node:url"
import withBundleAnalyzer from "@next/bundle-analyzer"
import { loadRootEnv } from "@telehealth/env"

// Load the workspace-root .env so API_URL and the NEXT_PUBLIC_* vars (which
// are inlined at build time) come from the single root .env — no per-app env
// files. Must run before Next reads process.env for rewrites or inlining.
loadRootEnv()

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// Get workspace root (go up two levels from apps/web/next.config.mjs)
const workspaceRoot = path.resolve(__dirname, "..", "..")

/**
 * API_URL (server-only):
 *   Used by Next.js rewrites to proxy /api/* → the NestJS backend.
 *   Local dev default: http://localhost:3001
 *
 * NEXT_PUBLIC_API_URL (client-side):
 *   Optional. Set this if the browser should call the API directly
 *   instead of going through Next's same-origin /api rewrites.
 *   Local default: empty (uses rewrites).
 */
const apiBaseUrl = process.env.API_URL || "http://localhost:3001"

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Transpile workspace packages
  transpilePackages: ["@workspace/ui", "@workspace/shared"],

  // Socket.IO's Engine.IO endpoint lives at `/socket.io/` with a trailing
  // slash. Next's default normalizer would 308 `/socket.io/` to
  // `/socket.io`, losing the slash the API mount requires; handle both
  // spellings in `rewrites()` below instead.
  skipTrailingSlashRedirect: true,

  // Optimize tree-shaking for icon libraries
  experimental: {
    optimizePackageImports: ["lucide-react", "@workspace/ui"],
    // Next buffers request bodies before proxying /api rewrites. The default
    // 10MB cap is below a max-size 10MB clinical document once multipart
    // overhead is added, which truncates the upload and makes the API fail
    // with a socket hang-up instead of returning its 413 validation error.
    // Leave headroom so the API's own 10MB limit remains authoritative.
    proxyClientMaxBodySize: "11mb",
  },

  // Turbopack configuration
  turbopack: {
    root: workspaceRoot,
  },

  // Image optimization
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "api.dicebear.com",
      },
    ],
  },

  // API rewrites - proxy /api/* to NestJS backend
  async rewrites() {
    return [
      // Better Auth endpoints
      {
        source: "/api/auth/:path*",
        destination: `${apiBaseUrl}/api/auth/:path*`,
      },
      // All other API endpoints
      {
        source: "/api/:path*",
        destination: `${apiBaseUrl}/api/:path*`,
      },
      // WebSocket (Socket.io). Engine.IO only serves the trailing-slash
      // mount, while the browser client requests `/socket.io/`; map both
      // forms onto the API's canonical path instead of letting Next strip
      // the slash with a redirect.
      {
        source: "/socket.io",
        destination: `${apiBaseUrl}/socket.io/`,
      },
      {
        source: "/socket.io/",
        destination: `${apiBaseUrl}/socket.io/`,
      },
      {
        source: "/socket.io/:path*",
        destination: `${apiBaseUrl}/socket.io/:path*`,
      },
    ]
  },

  // Headers for security
  async headers() {
    const isProduction = process.env.NODE_ENV === "production"
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=self, microphone=self, geolocation=(), payment=()",
          },
          // HSTS: only in production to avoid issues with localhost
          ...(isProduction
            ? [
                {
                  key: "Strict-Transport-Security",
                  value: "max-age=63072000; includeSubDomains; preload",
                },
              ]
            : []),
          // NOTE: The Content-Security-Policy header is generated per-request
          // with a fresh nonce in apps/web/proxy.ts (Next.js 16's renamed
          // middleware). A static CSP here would block Next.js's own inline
          // scripts (HMR/`__next_r`) and break dev mode. Do not re-add it here.
        ],
      },
    ]
  },
}

const withBundleAnalyzerConfig = withBundleAnalyzer({
  enabled: process.env.ANALYZE === "true",
})

export default withBundleAnalyzerConfig(nextConfig)
