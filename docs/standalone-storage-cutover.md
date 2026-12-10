# Storage provider: Supabase temporarily, independent S3 later

The application accesses object storage through the AWS SDK S3-compatible adapter in
`lib/storage/service.ts`. Database records store bucket-relative object keys; public
URLs are generated from `S3_PUBLIC_URL_*`, while private payment proofs use short-lived
signed URLs. The application does not use the Supabase JavaScript SDK or Supabase
Storage HTTP client at runtime.

## Current hosting arrangement

Until a VPS or independent object-storage provider is available, keep the files in
the existing Supabase Storage project by using its S3 protocol endpoint.

Configure these server-only environment variables:

- `S3_ENDPOINT`: the direct Storage hostname endpoint shown in the Supabase Dashboard Storage S3
  connection settings (normally `https://YOUR_PROJECT_REF.storage.supabase.co/storage/v1/s3`).
- `S3_REGION`: the region shown for the project.
- `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`: S3 access credentials generated
  from Supabase Storage S3 settings. Do not use the Supabase `service_role` key here.
- `S3_BUCKET_PRODUCTS=products`
- `S3_BUCKET_BANNERS=banners`
- `S3_BUCKET_PAYMENT_PROOFS=payment-proofs`
- `S3_PUBLIC_URL_PRODUCTS` and `S3_PUBLIC_URL_BANNERS`: public object URL prefixes
  for the corresponding public buckets.
- Keep `payment-proofs` private. The application serves proofs through short-lived
  signed URLs.

Set `S3_FORCE_PATH_STYLE=true` for Supabase Storage S3, as required by its S3 client
configuration. Use the direct `*.storage.supabase.co` hostname where available.

Create the three buckets in Supabase Storage if they do not already exist. Set
products and banners to public-read only if that matches the intended storefront
behavior. Keep payment proofs private. Do not grant broad write access to anon or
authenticated roles; uploads and deletes must happen server-side through the S3
credentials.

## Database provider

The application uses Prisma through `DATABASE_URL`. For now, this may point to the
existing Supabase PostgreSQL database. Use the connection details from the Supabase
Dashboard and prefer its connection pooler for serverless deployments when suitable.

Supabase Auth, Supabase JS/SSR clients, and Supabase Realtime are not required by the
application runtime in this branch. Keep database network access and credentials
server-side only.

## Later move to VPS / independent storage

When the VPS is ready:

1. Provision PostgreSQL 17 and an independent S3-compatible provider (for example
   Cloudflare R2, MinIO, or AWS S3).
2. Create the required buckets and access credentials on the new provider.
3. Replace `DATABASE_URL` and the `S3_*` environment variables.
4. Run the separately reviewed fresh-install database baseline and application tests.
5. Verify uploads, public product/banner images, private proof uploads, signed URLs,
   and deletes before switching production traffic.

The application service interfaces should remain unchanged. This branch deliberately
does not support legacy Supabase URL references or raw UUID session cookies: the
current records and files are test data, and a clean deployment should store only
bucket-relative object keys and signed application JWT sessions. Start a fresh test
dataset or upload files again after configuring the S3-compatible buckets.
