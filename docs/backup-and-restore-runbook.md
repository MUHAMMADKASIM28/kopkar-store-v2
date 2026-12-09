# Kopkar Store — Production Backup & Restore Runbook

Status: preparation guide for the `refactor/prisma-s3-foundation` branch  
Prepared: 2026-12-09

## Safety rules

- This procedure is an export/read operation against Production. Do not run `db push`, `migrate deploy`, `restore`, `storage:cleanup`, or any delete command against Production.
- Store backup files outside the Git repository. Never commit SQL dumps, payment proofs, customer data, or credentials.
- Do not paste database URLs, passwords, Supabase service-role keys, or S3 secrets into chat.
- Restore tests must use a separate disposable database/project, never Production.
- Keep the source Supabase buckets and objects unchanged until the backup and any later migration are verified.

## Production inventory checked 2026-12-09

Database project: `Kopkar Store` (PostgreSQL 17.12, ap-southeast-2).

| Table | Rows |
|---|---:|
| members | 1,951 |
| products | 25 |
| orders | 78 |
| order_items | 80 |
| stock_movements | 94 |
| user_addresses | 3 |
| banners | 7 |
| sessions | 0 |

Supabase Storage inventory:

| Bucket | Access | Objects | Bytes |
|---|---|---:|---:|
| products | public | 8 | 3,181,866 |
| banners | public | 7 | 11,209,408 |
| payment-proofs | private | 12 | 10,269,345 |
| **Total** | | **27** | **24,660,619** |

These counts are an inventory snapshot, not proof that a backup has been completed.

## A. Database logical backup (Windows PowerShell)

Prerequisites:
- Supabase CLI v4 installed and available as `supabase`; Docker Desktop is installed and running because the CLI runs `pg_dump` in a container.
- The local project `.env.local` contains a valid server-side `DATABASE_URL`.
- The database connection must be the Production database. Verify the host/project ref locally before proceeding.

**Important scope:** `supabase db dump` intentionally excludes Supabase-managed schemas such as `auth`, `storage`, and extension schemas. It exports application-owned schema/data and custom roles, not a byte-for-byte clone of the entire Supabase platform. Storage object bytes are backed up separately in section B. Custom policies/triggers on managed schemas must be inventoried separately; auth-managed user records are not included in these three dumps. A complete recovery or provider cutover therefore still needs a separately reviewed plan for any remaining `auth.users` foreign keys and customizations in managed schemas. Do not call this a complete platform backup until that gap is resolved.

From the repository root:

```powershell
$ErrorActionPreference = "Stop"

# Read DATABASE_URL from the untracked local .env.local without printing it.
$line = Get-Content .env.local | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
if (-not $line) { throw "DATABASE_URL tidak ditemukan di .env.local" }
$value = ($line -replace '^DATABASE_URL=', '').Trim()
if (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'"))) {
  $value = $value.Substring(1, $value.Length - 2)
}
if (-not $value.StartsWith("postgresql://") -and -not $value.StartsWith("postgres://")) {
  throw "DATABASE_URL bukan PostgreSQL URL"
}
$env:BACKUP_DATABASE_URL = $value
Remove-Variable value, line

$backupRoot = Join-Path $HOME "KopkarBackups"
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$backupDir = Join-Path $backupRoot "production-$stamp"
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null

supabase --version
supabase db dump --remote="$env:BACKUP_DATABASE_URL" -f (Join-Path $backupDir "roles.sql") --role-only
if ($LASTEXITCODE -ne 0) { throw "Export roles gagal" }

supabase db dump --remote="$env:BACKUP_DATABASE_URL" -f (Join-Path $backupDir "schema.sql")
if ($LASTEXITCODE -ne 0) { throw "Export schema gagal" }

supabase db dump --remote="$env:BACKUP_DATABASE_URL" -f (Join-Path $backupDir "data.sql") --use-copy --data-only -x "storage.buckets_vectors" -x "storage.vector_indexes"
if ($LASTEXITCODE -ne 0) { throw "Export data gagal" }

Get-ChildItem $backupDir | Select-Object Name, Length
Get-FileHash (Join-Path $backupDir "roles.sql") -Algorithm SHA256
Get-FileHash (Join-Path $backupDir "schema.sql") -Algorithm SHA256
Get-FileHash (Join-Path $backupDir "data.sql") -Algorithm SHA256
```

Keep `BACKUP_DATABASE_URL` only in the current PowerShell process. Close the terminal after the backup. Do not save it in a script or commit it. The current CLI uses `--remote`; older `--db-url`/`--linked` flags have been removed in CLI v4.

## B. Supabase Storage object backup

The app's S3 destination credentials are not automatically the source credentials for Supabase Storage. Generate/use the Supabase Storage S3 access key and secret from the Supabase Dashboard's Storage S3 connection settings. Configure them locally with an AWS CLI profile so the secret is not pasted into chat or committed:

```powershell
aws configure --profile kopkar-supabase-backup
```

Use the project's S3 endpoint and region shown in Supabase Dashboard. For this project the region is `ap-southeast-2`; the S3 endpoint has the form:

`https://lhpvxbtnubbrxytqvzes.supabase.co/storage/v1/s3`

Run from PowerShell, replacing only the local backup folder path with the folder created in section A:

```powershell
$backupDir = "C:\Users\YOUR_WINDOWS_USER\KopkarBackups\production-TIMESTAMP"
$endpoint = "https://lhpvxbtnubbrxytqvzes.supabase.co/storage/v1/s3"
$region = "ap-southeast-2"

New-Item -ItemType Directory -Force -Path "$backupDir\storage\products" | Out-Null
New-Item -ItemType Directory -Force -Path "$backupDir\storage\banners" | Out-Null
New-Item -ItemType Directory -Force -Path "$backupDir\storage\payment-proofs" | Out-Null

aws s3 sync s3://products "$backupDir\storage\products" --endpoint-url $endpoint --region $region --profile kopkar-supabase-backup
if ($LASTEXITCODE -ne 0) { throw "Backup bucket products gagal" }
aws s3 sync s3://banners "$backupDir\storage\banners" --endpoint-url $endpoint --region $region --profile kopkar-supabase-backup
if ($LASTEXITCODE -ne 0) { throw "Backup bucket banners gagal" }
aws s3 sync s3://payment-proofs "$backupDir\storage\payment-proofs" --endpoint-url $endpoint --region $region --profile kopkar-supabase-backup
if ($LASTEXITCODE -ne 0) { throw "Backup bucket payment-proofs gagal" }

aws s3 ls s3://products --recursive --summarize --endpoint-url $endpoint --region $region --profile kopkar-supabase-backup
aws s3 ls s3://banners --recursive --summarize --endpoint-url $endpoint --region $region --profile kopkar-supabase-backup
aws s3 ls s3://payment-proofs --recursive --summarize --endpoint-url $endpoint --region $region --profile kopkar-supabase-backup
```

Compare downloaded object counts and total bytes with the inventory snapshot above. If the source changed since the snapshot, refresh the inventory and explain the difference rather than assuming a mismatch is corruption.

## C. Integrity manifest and off-site copy

After both exports finish:

```powershell
Get-ChildItem $backupDir -Recurse -File |
  Get-FileHash -Algorithm SHA256 |
  Export-Csv (Join-Path $backupDir "SHA256-MANIFEST.csv") -NoTypeInformation
```

Copy the entire timestamped folder to a second, independent location (for example an encrypted external drive or a separate cloud storage account). Do not use the same Supabase project as the only backup destination.

## D. Restore test (separate database only)

1. Provision a disposable PostgreSQL database/project. Do not use the Production project.
2. Restore schema and data using a PostgreSQL/Supabase-compatible restore procedure, reviewing role ownership, extensions, grants, RLS policies, functions, and triggers.
3. Recreate or configure object buckets in the test storage provider, then copy the backed-up objects into those buckets.
4. Verify table row counts, key relationships, representative product/banner images, and private payment-proof access.
5. Record any restore errors and fix the runbook before declaring the backup recoverable.

A successful dump is not a successful backup until a restore test has completed. For a self-hosted PostgreSQL restore, review the Supabase-managed schema exclusions and remove/recreate application foreign keys to `auth.users` only as part of a separately tested migration. Supabase's managed `auth` and `storage` internals must not be blindly restored as ordinary schemas.

## E. Repeat schedule

- Database: daily.
- Storage: weekly and before any object migration.
- Full database + Storage: immediately before schema/provider cutovers.
- Restore drill: monthly, in an isolated environment.

## Current limitation

The ChatGPT GitHub/Supabase connectors can inspect project metadata and query rows, but they do not provide a safe local destination for PostgreSQL dump files or bulk Storage object downloads. Therefore this runbook prepares the exact local workflow; the actual export must be executed on the owner's computer, where credentials stay private. Do not report the backup as complete until the commands and restore test have succeeded.
