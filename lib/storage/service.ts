import 'server-only'

import {
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { GetObjectCommand } from '@aws-sdk/client-s3'
import { createAdminClient } from '@/lib/supabase/admin'

type StorageBucket = 'products' | 'banners' | 'payment-proofs'
type UploadOptions = { contentType: string; cacheControl?: string }

let s3Client: S3Client | null = null

function provider() {
  return (process.env.STORAGE_PROVIDER || 'supabase').toLowerCase()
}

function getS3Client() {
  if (s3Client) return s3Client
  const endpoint = process.env.S3_ENDPOINT
  const region = process.env.S3_REGION || 'auto'
  const accessKeyId = process.env.S3_ACCESS_KEY_ID
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY
  if (!accessKeyId || !secretAccessKey) {
    throw new Error('Konfigurasi kredensial S3 belum lengkap.')
  }
  s3Client = new S3Client({
    region,
    ...(endpoint ? { endpoint } : {}),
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

function supabaseObjectPath(bucket: StorageBucket, value: string): string | null {
  const markers = [
    `/storage/v1/object/public/${bucket}/`,
    `/storage/v1/object/sign/${bucket}/`,
    `/storage/v1/object/authenticated/${bucket}/`,
  ]
  for (const marker of markers) {
    const index = value.indexOf(marker)
    if (index >= 0) {
      try { return decodeURIComponent(value.slice(index + marker.length).split('?')[0]) }
      catch { return null }
    }
  }
  return null
}

function s3ObjectKey(bucket: StorageBucket, value: string): string | null {
  if (value.startsWith('s3/')) return value
  const publicBase = process.env[`S3_PUBLIC_URL_${bucket.replace(/-/g, '_').toUpperCase()}`]
  if (publicBase && value.startsWith(publicBase.replace(/\/$/, '') + '/')) {
    return decodeURIComponent(value.slice(publicBase.replace(/\/$/, '').length + 1))
  }
  return null
}

function legacySupabaseClient() {
  return createAdminClient()
}

export function getPublicStorageUrl(
  bucket: StorageBucket,
  value: string | null | undefined,
): string | null {
  if (!value) return null
  const input = value.trim()
  if (!input) return null
  const key = s3ObjectKey(bucket, input)
  if (key) {
    const base = process.env[`S3_PUBLIC_URL_${bucket.replace(/-/g, '_').toUpperCase()}`]
    if (!base) return null
    return `${base.replace(/\/$/, '')}/${key.split('/').map(encodeURIComponent).join('/')}`
  }
  if (/^https?:\/\//i.test(input)) return input
  if (provider() !== 's3' && !input.includes('..') && !input.startsWith('/')) {
    return legacySupabaseClient().storage.from(bucket).getPublicUrl(input).data.publicUrl
  }
  return null
}

export async function uploadStorageObject(
  bucket: StorageBucket,
  key: string,
  file: File,
  options: UploadOptions,
): Promise<{ key: string; url: string | null }> {
  if (provider() === 's3') {
    const objectKey = `s3/${key.replace(/^\/+/, '')}`
    const publicBase = bucket === 'payment-proofs' ? null : process.env[`S3_PUBLIC_URL_${bucket.replace(/-/g, '_').toUpperCase()}`]
    if (bucket !== 'payment-proofs' && !publicBase) {
      throw new Error(`S3_PUBLIC_URL_${bucket.replace(/-/g, '_').toUpperCase()} wajib diatur untuk gambar publik.`)
    }
    const body = Buffer.from(await file.arrayBuffer())
    await getS3Client().send(new PutObjectCommand({
      Bucket: getS3Bucket(bucket),
      Key: objectKey,
      Body: body,
      ContentType: options.contentType,
      CacheControl: options.cacheControl || '3600',
    }))
    if (bucket === 'payment-proofs') return { key: objectKey, url: null }
    return { key: objectKey, url: `${publicBase!.replace(/\/$/, '')}/${objectKey.split('/').map(encodeURIComponent).join('/')}` }
  }

  const client = legacySupabaseClient()
  const { error } = await client.storage.from(bucket).upload(key, file, {
    contentType: options.contentType,
    cacheControl: options.cacheControl || '3600',
    upsert: false,
  })
  if (error) throw new Error(error.message || 'Gagal mengunggah file.')
  const url = bucket === 'payment-proofs'
    ? null
    : client.storage.from(bucket).getPublicUrl(key).data.publicUrl
  return { key, url }
}

export async function deleteStorageObject(bucket: StorageBucket, value: string | null | undefined) {
  if (!value) return
  const input = value.trim()
  if (!input) return

  const s3Key = s3ObjectKey(bucket, input)
  if (s3Key) {
    await getS3Client().send(new DeleteObjectCommand({
      Bucket: getS3Bucket(bucket), Key: s3Key,
    }))
    return
  }

  const legacyPath = supabaseObjectPath(bucket, input) ||
    (!/^https?:\/\//i.test(input) && !input.startsWith('s3/') ? input : null)
  if (legacyPath) {
    const { error } = await legacySupabaseClient().storage.from(bucket).remove([legacyPath])
    if (error) throw new Error(error.message || 'Gagal menghapus file lama.')
  }
}

export async function createStorageDownloadUrl(
  bucket: StorageBucket,
  value: string,
  expiresInSeconds = 300,
): Promise<string | null> {
  const s3Key = s3ObjectKey(bucket, value)
  if (s3Key) {
    const command = new GetObjectCommand({ Bucket: getS3Bucket(bucket), Key: s3Key })
    return getSignedUrl(getS3Client(), command, { expiresIn: Math.max(60, Math.min(expiresInSeconds, 604800)) })
  }

  const legacyPath = supabaseObjectPath(bucket, value) ||
    (!/^https?:\/\//i.test(value) && !value.startsWith('s3/') ? value : null)
  if (legacyPath) {
    const { data, error } = await legacySupabaseClient().storage
      .from(bucket).createSignedUrl(legacyPath, Math.max(60, Math.min(expiresInSeconds, 604800)))
    if (error || !data?.signedUrl) return null
    return data.signedUrl
  }

  // Preserve already-public legacy links during the object-copy window.
  if (/^https?:\/\//i.test(value)) return value
  return null
}

export function storageObjectKey(value: string | null | undefined, bucket: StorageBucket): string | null {
  if (!value || typeof value !== 'string') return null
  const input = value.trim()
  if (!input) return null
  const s3Key = s3ObjectKey(bucket, input)
  if (s3Key) return s3Key
  const legacyPath = supabaseObjectPath(bucket, input)
  if (legacyPath) return legacyPath
  if (!/^https?:\/\//i.test(input) && !input.includes('..') && !input.startsWith('/')) return input
  return null
}
