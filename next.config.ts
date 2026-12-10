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

// Enforce the audited policy. The Vercel Preview toolbar is intentionally not
// allowlisted because it is platform tooling, not an application dependency.
const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "frame-src 'none'",
  "form-action 'self'",
  "script-src 'self' 'unsafe-inline'",
  "script-src-attr 'none'",
  "style-src 'self' 'unsafe-inline'",
  `img-src ${[...imageSources].join(" ")}`,
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
].join("; ");


// Next Image must allow the configured public object URLs, not a provider-specific
// hostname. This keeps the image pipeline portable across Supabase Storage, R2,
// MinIO behind HTTPS, and AWS S3.
const imageRemotePatterns: NonNullable<NonNullable<NextConfig["images"]>["remotePatterns"]> = [];
for (const value of [
  process.env.S3_PUBLIC_URL_PRODUCTS,
  process.env.S3_PUBLIC_URL_BANNERS,
]) {
  if (!value) continue;
  try {
    const url = new URL(value);
    if (url.protocol === "https:") {
      imageRemotePatterns.push({
        protocol: "https",
        hostname: url.hostname,
        ...(url.port ? { port: url.port } : {}),
        pathname: `${url.pathname.replace(/\\/$/, "")}/**`,
      });
    }
  } catch {
    // Ignore malformed optional public URL configuration.
  }
}

if (!process.env.S3_ENDPOINT && process.env.S3_REGION && process.env.S3_REGION !== "auto") {
  const region = process.env.S3_REGION;
  const buckets = [
    process.env.S3_BUCKET_PRODUCTS,
    process.env.S3_BUCKET_BANNERS,
  ].filter((bucket): bucket is string => Boolean(bucket));

  for (const bucket of buckets) {
    imageRemotePatterns.push(process.env.S3_FORCE_PATH_STYLE === "true"
      ? { protocol: "https", hostname: `s3.${region}.amazonaws.com`, pathname: `/${bucket}/**` }
      : { protocol: "https", hostname: `${bucket}.s3.${region}.amazonaws.com`, pathname: "/**" });
  }
}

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
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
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
    remotePatterns: imageRemotePatterns,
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
