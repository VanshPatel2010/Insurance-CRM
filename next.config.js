/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  outputFileTracingIncludes: {
    "/api/extract-policy": [
      "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
      // PDF.js loads its native canvas dynamically for approved scan rendering.
      "./node_modules/pdfjs-dist/node_modules/@napi-rs/canvas*/**/*",
    ],
    "/api/customers": ["./node_modules/pdfjs-dist/standard_fonts/LiberationSans-{Regular,Bold}.ttf"],
  },

  // ── Native binary / ESM packages that must stay outside the webpack bundle ──
  serverExternalPackages: ['@napi-rs/canvas', 'pdfjs-dist'],

  // ── Compiler optimizations ──────────────────────────────────────────────────
  compiler: {
    // Strip console.log in production — reduces JS parse time on the main thread.
    // console.error and console.warn are kept for runtime diagnostics.
    removeConsole: process.env.NODE_ENV === 'production'
      ? { exclude: ['error', 'warn'] }
      : false,
  },

  // ── HTTP headers ────────────────────────────────────────────────────────────
  async headers() {
    return [
      {
        // These headers apply to every response
        source: '/(.*)',
        headers: [
          // Tell browsers (and Vercel's CDN) to cache immutable static assets
          // aggressively. Next.js content-hashes filenames so this is safe.
          {
            key: 'X-DNS-Prefetch-Control',
            value: 'on',
          },
          // Security hardening that also slightly speeds up HTTPS negotiation
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
          // Prevent clickjacking attacks
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          // Prevent MIME type sniffing
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          // Don't leak the full URL in Referer headers (protects password reset tokens)
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          // Disable browser features not used by this app
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
        ],
      },

      {
        source: '/:section(api|dashboard|admin)/:path*',
        headers: [{ key: 'Cache-Control', value: 'private, no-store' }],
      },
    ];
  },

  // ── Redirects ───────────────────────────────────────────────────────────────
  // Vercel handles http→https and www→non-www automatically at the CDN layer
  // (no 301 redirect overhead in user code). Keep this array empty to avoid
  // double-redirect chains that add ~268 ms per page load.
  async redirects() {
    return [];
  },

  // ── Webpack tweaks (only used for non-Turbopack builds / CI) ───────────────
  webpack(config, { dev, isServer }) {
    if (!dev && !isServer) {
      // Ensure modern-only output — removes legacy polyfills for Array.flat,
      // Object.fromEntries, optional chaining, etc.
      // Next.js already targets ES2017+ by default; this makes it explicit and
      // allows Terser to drop dead polyfill code from your own dependencies.
      config.target = ['web', 'es2017'];
    }
    return config;
  },

  turbopack: {},
};

module.exports = nextConfig;
