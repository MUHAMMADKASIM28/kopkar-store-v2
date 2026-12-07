# Storage cutover to S3-compatible storage

The application runtime now uses only the AWS SDK S3-compatible adapter. Supabase
Storage is not an application runtime dependency. Existing file references may still
point to legacy Supabase objects until the one-time copy is run.

## Required environment

Application runtime:
- `S3_ENDPOINT`: optional for AWS S3; required for MinIO/R2-compatible endpoints.
- `S3_REGION`: AWS region, `auto` for Cloudflare R2.
- `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`.
- `S3_BUCKET_PRODUCTS`, `S3_BUCKET_BANNERS`, `S3_BUCKET_PAYMENT_PROOFS`.
- `S3_PUBLIC_URL_PRODUCTS` and `S3_PUBLIC_URL_BANNERS`: public base URL for each
  bucket (custom domain or public bucket URL, without trailing slash).
- Keep the payment-proof bucket private; its access is through short-lived signed URLs.
- `S3_FORCE_PATH_STYLE=true` is commonly needed by MinIO. Use the setting required
  by your S3-compatible provider.

One-time migration script only:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `DATABASE_URL` pointing at the database that currently stores the references.

Do not put the source service-role key in Vercel production environment after the
one-time migration. It is not needed by the app runtime.

## Migration procedure

1. Configure S3 buckets, credentials, public URLs, and a private payment-proof bucket.
2. Keep the old Supabase buckets and objects intact.
3. Pull the migration branch and install dependencies.
4. Run `npm run storage:migrate:s3` first. This is a dry run and does not change files
   or database references.
5. Review the listed reference counts and bucket configuration.
6. Run `npm run storage:migrate:s3 -- --apply`. The script downloads referenced
   objects, uploads them under `s3/<old-object-path>`, verifies byte length and
   SHA-256 metadata, then updates the corresponding database reference.
7. Check product/banner images and payment-proof signed URLs before removing any
   source credentials or old buckets.
8. Keep source Supabase objects for a rollback window. The script never deletes them.

If any object fails to copy or verify, the database reference for that object is not
updated. Re-run after correcting the error; already migrated `s3/` keys are skipped.

## Database provider

This storage cutover does not migrate PostgreSQL. The app uses Prisma and can connect
to any compatible PostgreSQL instance through `DATABASE_URL`; the current value may
still point to Supabase PostgreSQL. Moving to a VPS is a separate backup/restore and
connection cutover.
