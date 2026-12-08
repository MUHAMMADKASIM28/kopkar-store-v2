import { createHash } from 'node:crypto'
import { config } from 'dotenv'
import { Pool } from 'pg'
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'

// Relocates s3/<key> objects to <key>. Source objects are never deleted.
config({ path: '.env.local' })
config({ path: '.env', override: false })

const apply = process.argv.includes('--apply')
const databaseUrl = process.env.DATABASE_URL
const accessKeyId = process.env.S3_ACCESS_KEY_ID
const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY

if (!databaseUrl || !accessKeyId || !secretAccessKey) {
  throw new Error('Lengkapi DATABASE_URL, S3_ACCESS_KEY_ID, dan S3_SECRET_ACCESS_KEY.')
}

const buckets = {
  products: process.env.S3_BUCKET_PRODUCTS,
  banners: process.env.S3_BUCKET_BANNERS,
  'payment-proofs': process.env.S3_BUCKET_PAYMENT_PROOFS,
}
for (const [name, bucket] of Object.entries(buckets)) {
  if (!bucket) throw new Error(`Environment bucket untuk ${name} belum diatur.`)
}

const s3 = new S3Client({
  region: process.env.S3_REGION || 'auto',
  ...(process.env.S3_ENDPOINT ? { endpoint: process.env.S3_ENDPOINT } : {}),
  forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
  credentials: { accessKeyId, secretAccessKey },
})
const pool = new Pool({ connectionString: databaseUrl, max: 2 })

const sources = [
  {
    bucket: 'products',
    table: 'public.products',
    column: 'image_url',
    select: "SELECT DISTINCT image_url AS value FROM public.products WHERE image_url LIKE 's3/%'",
  },
  {
    bucket: 'banners',
    table: 'public.banners',
    column: 'image_url',
    select: "SELECT DISTINCT image_url AS value FROM public.banners WHERE image_url LIKE 's3/%'",
  },
  {
    bucket: 'payment-proofs',
    table: 'public.orders',
    column: 'payment_proof_url',
    select: "SELECT DISTINCT payment_proof_url AS value FROM public.orders WHERE payment_proof_url LIKE 's3/%'",
  },
]

function destinationKey(value) {
  if (typeof value !== 'string' || !value.startsWith('s3/')) return null
  const key = value.slice(3)
  if (
    !key ||
    key.length > 1024 ||
    key.startsWith('/') ||
    key.includes('\\') ||
    /[\u0000-\u001f\u007f]/.test(key) ||
    key.split('/').some(part => !part || part === '.' || part === '..')
  ) return null
  return key
}

async function readObject(bucket, key) {
  const result = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
  if (!result.Body) throw new Error(`Objek tidak memiliki body: ${bucket}/${key}`)
  const bytes = Buffer.from(await result.Body.transformToByteArray())
  return {
    bytes,
    contentType: result.ContentType || 'application/octet-stream',
    cacheControl: result.CacheControl,
    metadata: result.Metadata,
    checksum: createHash('sha256').update(bytes).digest('hex'),
  }
}

async function exists(bucket, key) {
  try {
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
    return { exists: true, size: head.ContentLength ?? null }
  } catch (error) {
    const status = error?.$metadata?.httpStatusCode
    if (status === 404 || error?.name === 'NotFound' || error?.name === 'NoSuchKey') {
      return { exists: false }
    }
    throw error
  }
}

async function updateReferences(source, oldValue, newValue) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await client.query(
      `UPDATE ${source.table} SET ${source.column} = $1 WHERE ${source.column} = $2`,
      [newValue, oldValue],
    )
    await client.query('COMMIT')
    return result.rowCount || 0
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

async function relocate(source, oldKey) {
  const newKey = destinationKey(oldKey)
  if (!newKey) throw new Error('INVALID_KEY')

  const sourceState = await exists(buckets[source.bucket], oldKey)
  if (!sourceState.exists) throw new Error('SOURCE_MISSING')

  const destinationState = await exists(buckets[source.bucket], newKey)
  const original = await readObject(buckets[source.bucket], oldKey)

  if (destinationState.exists) {
    const existing = await readObject(buckets[source.bucket], newKey)
    if (existing.checksum !== original.checksum || existing.bytes.length !== original.bytes.length) {
      throw new Error('DESTINATION_CONFLICT: file tujuan sudah ada tetapi isinya berbeda; tidak ditimpa.')
    }
  } else if (apply) {
    await s3.send(new PutObjectCommand({
      Bucket: buckets[source.bucket],
      Key: newKey,
      Body: original.bytes,
      ContentLength: original.bytes.length,
      ContentType: original.contentType,
      ...(original.cacheControl ? { CacheControl: original.cacheControl } : {}),
      ...(original.metadata ? { Metadata: original.metadata } : {}),
    }))

    const copied = await readObject(buckets[source.bucket], newKey)
    if (copied.bytes.length !== original.bytes.length || copied.checksum !== original.checksum) {
      throw new Error('CHECKSUM_MISMATCH: verifikasi hasil salinan gagal; referensi database belum diubah.')
    }
  }

  const updated = apply
    ? await updateReferences(source, oldKey, newKey)
    : null

  return {
    status: destinationState.exists ? 'DESTINATION_IDENTICAL' : (apply ? 'COPIED_AND_VERIFIED' : 'WOULD_COPY'),
    source: oldKey,
    destination: newKey,
    bytes: original.bytes.length,
    sha256: original.checksum,
    referencesUpdated: updated,
  }
}

async function main() {
  console.log(`MODE: ${apply ? 'APPLY' : 'DRY RUN'}`)
  console.log('Objek sumber tidak pernah dihapus oleh script ini.')
  if (!apply) console.log('Dry-run hanya membaca objek dan database; tidak ada perubahan.')

  let ok = 0
  let failed = 0

  for (const source of sources) {
    const result = await pool.query(source.select)
    console.log(`\\n[${source.bucket}] ${result.rows.length} referensi unik`)
    for (const row of result.rows) {
      try {
        const report = await relocate(source, row.value)
        console.log(JSON.stringify(report))
        ok++
      } catch (error) {
        console.error(JSON.stringify({
          status: 'FAILED',
          bucket: source.bucket,
          source: row.value,
          reason: error?.message || String(error),
        }))
        failed++
      }
    }
  }

  console.log(`\\nRINGKASAN: berhasil/dapat diproses=${ok}; gagal=${failed}`)
  if (failed) process.exitCode = 1
  if (!apply) console.log('Belum ada objek disalin atau referensi database diperbarui.')
  else console.log('Referensi database yang cocok telah diperbarui; objek sumber lama tetap dipertahankan.')
}

try {
  await main()
} finally {
  await pool.end()
}
