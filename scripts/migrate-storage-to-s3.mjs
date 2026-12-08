import { createHash } from 'node:crypto'
import { config } from 'dotenv'
import { Pool } from 'pg'
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'

// Load local secrets for manual runs; shell/CI environment variables take precedence.
config({ path: '.env.local' })
config({ path: '.env', override: false })

const apply = process.argv.includes('--apply')
const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const databaseUrl = process.env.DATABASE_URL
const endpoint = process.env.S3_ENDPOINT
const region = process.env.S3_REGION || 'auto'
const accessKeyId = process.env.S3_ACCESS_KEY_ID
const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY

if (!supabaseUrl || !supabaseKey || !databaseUrl || !accessKeyId || !secretAccessKey) {
  throw new Error('Lengkapi SUPABASE_URL/NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DATABASE_URL, S3_ACCESS_KEY_ID, dan S3_SECRET_ACCESS_KEY.')
}

const buckets = {
  products: process.env.S3_BUCKET_PRODUCTS,
  banners: process.env.S3_BUCKET_BANNERS,
  'payment-proofs': process.env.S3_BUCKET_PAYMENT_PROOFS,
}
for (const [name, bucket] of Object.entries(buckets)) {
  if (!bucket) throw new Error(`Environment S3_BUCKET_${name.replace(/-/g, '_').toUpperCase()} belum diatur.`)
}
for (const bucket of ['products', 'banners']) {
  if (!process.env[`S3_PUBLIC_URL_${bucket.toUpperCase()}`]) {
    throw new Error(`S3_PUBLIC_URL_${bucket.toUpperCase()} wajib diatur untuk objek publik.`)
  }
}

const s3 = new S3Client({
  region,
  ...(endpoint ? { endpoint } : {}),
  forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
  credentials: { accessKeyId, secretAccessKey },
})
const pool = new Pool({ connectionString: databaseUrl, max: 2 })

function encodePath(path) {
  return path.split('/').map(encodeURIComponent).join('/')
}

function extractLegacyPath(bucket, value) {
  if (!value || typeof value !== 'string') return null
  const input = value.trim()
  if (!input || input.startsWith('s3/')) return null
  if (/^https?:\/\//i.test(input)) {
    try {
      const url = new URL(input)
      const markers = [
        `/storage/v1/object/public/${bucket}/`,
        `/storage/v1/object/sign/${bucket}/`,
        `/storage/v1/object/authenticated/${bucket}/`,
      ]
      for (const marker of markers) {
        const index = url.pathname.indexOf(marker)
        if (index >= 0) return decodeURIComponent(url.pathname.slice(index + marker.length))
      }
      return null
    } catch {
      return null
    }
  }
  if (input.length > 1024 || input.startsWith('/') || input.includes('..')) return null
  return input
}

async function downloadLegacyObject(bucket, key) {
  const url = `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/authenticated/${bucket}/${encodePath(key)}`
  const response = await fetch(url, {
    headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
  })
  if (!response.ok) throw new Error(`Download Supabase Storage gagal (${bucket}/${key}): HTTP ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  const contentType = response.headers.get('content-type') || 'application/octet-stream'
  return { bytes, contentType }
}

async function copyAndVerify(bucket, key) {
  const { bytes, contentType } = await downloadLegacyObject(bucket, key)
  const checksum = createHash('sha256').update(bytes).digest('hex')
  // Copy legacy objects directly to the bucket root.
  const objectKey = key
  await s3.send(new PutObjectCommand({
    Bucket: buckets[bucket],
    Key: objectKey,
    Body: bytes,
    ContentLength: bytes.length,
    ContentType: contentType,
    CacheControl: bucket === 'payment-proofs' ? 'private, no-store' : '3600',
    Metadata: { sha256: checksum },
  }))
  const head = await s3.send(new HeadObjectCommand({
    Bucket: buckets[bucket], Key: objectKey,
  }))
  if (head.ContentLength !== bytes.length) {
    throw new Error(`Ukuran objek S3 tidak cocok untuk ${bucket}/${key}`)
  }

  // Verify the bytes stored by the destination, not only user-supplied metadata.
  const downloaded = await s3.send(new GetObjectCommand({
    Bucket: buckets[bucket], Key: objectKey,
  }))
  if (!downloaded.Body) {
    throw new Error(`Objek S3 tidak memiliki body saat diverifikasi: ${bucket}/${key}`)
  }
  const verifiedBytes = Buffer.from(await downloaded.Body.transformToByteArray())
  const verifiedChecksum = createHash('sha256').update(verifiedBytes).digest('hex')
  if (verifiedBytes.length !== bytes.length || verifiedChecksum !== checksum) {
    throw new Error(`Verifikasi SHA-256 S3 gagal untuk ${bucket}/${key}`)
  }
  return objectKey
}

async function updateReference(bucket, oldValue, newKey) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    let result
    if (bucket === 'products') {
      result = await client.query(
        'UPDATE public.products SET image_url = $1 WHERE image_url = $2',
        [newKey, oldValue],
      )
    } else if (bucket === 'banners') {
      result = await client.query(
        'UPDATE public.banners SET image_url = $1 WHERE image_url = $2',
        [newKey, oldValue],
      )
    } else {
      result = await client.query(
        'UPDATE public.orders SET payment_proof_url = $1 WHERE payment_proof_url = $2',
        [newKey, oldValue],
      )
    }
    await client.query('COMMIT')
    return result.rowCount || 0
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

async function main() {
  const [products, banners, proofs] = await Promise.all([
    pool.query('SELECT DISTINCT image_url AS value FROM public.products WHERE image_url IS NOT NULL'),
    pool.query('SELECT DISTINCT image_url AS value FROM public.banners WHERE image_url IS NOT NULL'),
    pool.query('SELECT DISTINCT payment_proof_url AS value FROM public.orders WHERE payment_proof_url IS NOT NULL'),
  ])

  const sources = [
    ...products.rows.map(row => ({ bucket: 'products', value: row.value })),
    ...banners.rows.map(row => ({ bucket: 'banners', value: row.value })),
    ...proofs.rows.map(row => ({ bucket: 'payment-proofs', value: row.value })),
  ]
  const tasks = new Map()
  for (const source of sources) {
    const key = extractLegacyPath(source.bucket, source.value)
    if (!key) continue
    const taskId = `${source.bucket}: ${key}`
    if (!tasks.has(taskId)) tasks.set(taskId, { bucket: source.bucket, key, values: new Set() })
    tasks.get(taskId).values.add(source.value)
  }

  console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'}`)
  console.log(`Referensi database: ${sources.length}; objek legacy unik: ${tasks.size}`)
  if (!apply) {
    console.log('Belum ada file yang disalin atau database yang diubah.')
    console.log('Periksa konfigurasi bucket/URL S3, lalu jalankan ulang dengan --apply untuk menyalin dan memperbarui referensi.')
    return
  }

  let copied = 0
  let failed = 0
  let updated = 0
  for (const task of tasks.values()) {
    try {
      const newKey = await copyAndVerify(task.bucket, task.key)
      for (const oldValue of task.values) {
        updated += await updateReference(task.bucket, oldValue, newKey)
      }
      copied++
      console.log(`OK ${task.bucket}/${task.key} -> ${newKey}`)
    } catch (error) {
      failed++
      console.error(`GAGAL ${task.bucket}/${task.key}:`, error)
    }
  }

  console.log(`Selesai. Objek berhasil disalin: ${copied}; gagal: ${failed}; referensi DB diperbarui: ${updated}.`)
  console.log('Objek sumber Supabase tidak dihapus. Pertahankan sampai masa verifikasi dan rollback selesai.')
  if (failed > 0) process.exitCode = 1
}

try {
  await main()
} finally {
  await pool.end()
}
