import type { NextConfig } from "next";

// Build a narrow image allowlist from configured storage endpoints.
// These values are public origins, not credentials.
function getHttpsOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.origin : null;
  } catch {
    return null;
  }
}

const imageSources = new Set(["'self'", "blob:", "data:"]);
for (const value of [
  process.env.S3_PUBLIC_URL_PRODUCTS,
  process.env.S3_PUBLIC_URL_BANNERS,
  process.env.S3_ENDPOINT,
  process.env.SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_URL,
]) {
  const origin = getHttpsOrigin(value);
  if (origin) imageSources.add(origin);
}

// Support the standard AWS endpoint when no custom S3 endpoint is configured.
if (!process.env.S3_ENDPOINT && process.env.S3_REGION && process.env.S3_REGION !== "auto") {
  const region = process.env.S3_REGION;
  const buckets = [
    process.env.S3_BUCKET_PRODUCTS,
    process.env.S3_BUCKET_BANNERS,
    process.env.S3_BUCKET_PAYMENT_PROOFS,
  ].filter((bucket): bucket is string => Boolean(bucket));

  if (process.env.S3_FORCE_PATH_STYLE === "true") {
    imageSources.add(`https://s3.${region}.amazonaws.com`);
  } else {
    for (const bucket of buckets) {
      imageSources.add(`https://${bucket}.s3.${region}.amazonaws.com`);
    }
  }
}

// Start in report-only mode so Preview can reveal missing origins without
// blocking the current application. Enforcing a nonce-based CSP is a separate
// decision because it changes Next.js rendering and caching behavior.
const cspReportOnly = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  `img-src ${[...imageSources].join(" ")}`,
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  ...(process.env.NODE_ENV === "production" ? ["upgrade-insecure-requests"] : []),
].join("; ");

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), usb=()" },
          { key: "Content-Security-Policy-Report-Only", value: cspReportOnly },
        ],
      },
    ];
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "6mb",
    },
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
