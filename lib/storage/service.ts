import 'server-only'

import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

export type StorageBucket = 'products' | 'banners' | 'payment-proofs'
type UploadOptions = { contentType: string; cacheControl?: string }

// Only accept public object URLs that belong to a configured bucket prefix.
// URLs are normalized back to bucket-relative keys before being stored or used.
export function isTrustedStorageUrl(value: string): boolean {
  for (const configured of [
    process.env.S3_PUBLIC_URL_PRODUCTS,
    process.env.S3_PUBLIC_URL_BANNERS,
  ]) {
    if (!configured) continue
    try {
      const base = new URL(configured)
      const candidate = new URL(value)
      if (
        base.protocol === 'https:' &&
        candidate.protocol === 'https:' &&
        !candidate.username && !candidate.password &&
        !candidate.search && !candidate.hash &&
        candidate.origin === base.origin &&
        candidate.pathname.startsWith(base.pathname.replace(/\\/$/, '') + '/')
      ) return true
    } catch {
      // Ignore malformed optional provider configuration.
    }
  }
  return false
}

let s3Client: S3Client | null = null

function getS3Client() {
  if (s3Client) return s3Client
  const accessKeyId = process.env.S3_ACCESS_KEY_ID
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY
  if (!accessKeyId || !secretAccessKey) {
    throw new Error('Konfigurasi kredensial S3 belum lengkap.')
  }
  s3Client = new S3Client({
    region: process.env.S3_REGION || 'auto',
    ...(process.env.S3_ENDPOINT ? { endpoint: process.env.S3_ENDPOINT } : {}),
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
    credentials: { accessKeyId, secretAccessKey },
  })
  return s3Client
}

function getS3Bucket(bucket: StorageBucket) {
  const envName = `S3_BUCKET_${bucket.replace(/-/g, '_').toUpperCase()}`
  const value = process.env[envName]
  if (!value) throw new Error(`Environment ${envName} belum diatur.`)
  return value
}

// S3 treats keys as opaque strings, but reject malformed paths so an untrusted
// database value cannot address unexpected keys or create ambiguous public URLs.
function isSafeObjectKey(value: string): boolean {
  if (
    !value ||
    value.length > 1024 ||
    value.startsWith('/') ||
    value.includes('\\') ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) return false

  return value.split('/').every(segment =>
    segment.length > 0 && segment !== '.' && segment !== '..'
  )
}

function s3ObjectKey(bucket: StorageBucket, value: string): string | null {
  const publicBase = process.env[`S3_PUBLIC_URL_${bucket.replace(/-/g, '_').toUpperCase()}`]
  if (publicBase && /^https:\/\//i.test(value)) {
    try {
      const base = new URL(publicBase)
      const candidate = new URL(value)
      const basePath = base.pathname.replace(/\\/$/, '')
      if (
        base.protocol === 'https:' &&
        candidate.protocol === 'https:' &&
        !candidate.username && !candidate.password &&
        !candidate.search && !candidate.hash &&
        candidate.origin === base.origin &&
        candidate.pathname.startsWith(basePath + '/')
      ) {
        const encodedKey = candidate.pathname.slice(basePath.length + 1)
        const key = encodedKey.split('/').map(segment => decodeURIComponent(segment)).join('/')
        return isSafeObjectKey(key) ? key : null
      }
    } catch {
      return null
    }
    return null
  }

  // New database references contain only bucket-relative object keys.
  if (/^https?:\\/\\//i.test(value)) return null
  return isSafeObjectKey(value) ? value : null
}

function publicUrl(bucket: StorageBucket, key: string) {
  const envName = `S3_PUBLIC_URL_${bucket.replace(/-/g, '_').toUpperCase()}`
  const base = process.env[envName]
  if (!base) throw new Error(`Environment ${envName} wajib diatur untuk gambar publik.`)
  if (!isSafeObjectKey(key)) throw new Error('Object key Storage tidak valid.')
  return `${base.replace(/\/$/, '')}/${key.split('/').map(encodeURIComponent).join('/')}`
}

function signedUrlForKey(bucket: StorageBucket, key: string, expiresInSeconds: number) {
  const command = new GetObjectCommand({ Bucket: getS3Bucket(bucket), Key: key })
  return getSignedUrl(getS3Client(), command, {
    expiresIn: Math.max(60, Math.min(expiresInSeconds, 604800)),
  })
}

export async function uploadStorageObject(
  bucket: StorageBucket,
  key: string,
  file: File,
  options: UploadOptions,
): Promise<{ key: string; url: string | null }> {
  const normalizedKey = key.replace(/^\/+/, '')
  if (!isSafeObjectKey(normalizedKey)) {
    throw new Error('Object key Storage tidak valid.')
  }
  // Store objects directly at the bucket root; no synthetic "s3/" folder.
  const objectKey = normalizedKey
  if (bucket !== 'payment-proofs') {
    const envName = `S3_PUBLIC_URL_${bucket.replace(/-/g, '_').toUpperCase()}`
    if (!process.env[envName]) throw new Error(`Environment ${envName} wajib diatur untuk gambar publik.`)
  }
  const body = Buffer.from(await file.arrayBuffer())
  // Payment proofs are private and must not be retained by shared/browser caches.
  const cacheControl = bucket === 'payment-proofs'
    ? 'private, no-store'
    : (options.cacheControl || 'public, max-age=31536000, immutable')
  await getS3Client().send(new PutObjectCommand({
    Bucket: getS3Bucket(bucket),
    Key: objectKey,
    Body: body,
    ContentType: options.contentType,
    CacheControl: cacheControl,
  }))
  return {
    key: objectKey,
    url: bucket === 'payment-proofs' ? null : publicUrl(bucket, objectKey),
  }
}

export async function deleteStorageObject(bucket: StorageBucket, value: string | null | undefined) {
  if (!value) return
  const input = value.trim()
  if (!input) return
  const key = s3ObjectKey(bucket, input)
  // Legacy Supabase objects are intentionally retained; migrate and verify them
  // with scripts/migrate-storage-to-s3.mjs before removing the old source.
  if (!key) return
  await getS3Client().send(new DeleteObjectCommand({
    Bucket: getS3Bucket(bucket), Key: key,
  }))
}

export async function createStorageDownloadUrlForObjectKey(
  bucket: StorageBucket,
  key: string,
  expiresInSeconds = 300,
): Promise<string | null> {
  // This explicit-key entry point accepts validated bucket-relative object keys.
  if (!isSafeObjectKey(key)) return null
  return signedUrlForKey(bucket, key, expiresInSeconds)
}

export async function createStorageDownloadUrl(
  bucket: StorageBucket,
  value: string,
  expiresInSeconds = 300,
): Promise<string | null> {
  const key = s3ObjectKey(bucket, value)
  if (!key) return isTrustedStorageUrl(value) ? value : null
  return signedUrlForKey(bucket, key, expiresInSeconds)
}

export function getPublicStorageUrl(
  bucket: StorageBucket,
  value: string | null | undefined,
): string | null {
  if (!value) return null
  const input = value.trim()
  if (!input) return null
  const key = s3ObjectKey(bucket, input)
  if (key) return publicUrl(bucket, key)
  // Keep legacy public links readable until the one-time copy script updates DB references.
  if (isTrustedStorageUrl(input)) return input
  return null
}

export function storageObjectKey(value: string | null | undefined, bucket: StorageBucket): string | null {
  if (!value || typeof value !== 'string') return null
  return s3ObjectKey(bucket, value.trim())
}
