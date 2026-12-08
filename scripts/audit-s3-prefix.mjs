import { config } from 'dotenv'
import { Pool } from 'pg'
import { HeadObjectCommand, S3Client } from '@aws-sdk/client-s3'

// Read-only inventory: this script never copies, updates, or deletes objects.
config({ path: '.env.local' })
config({ path: '.env', override: false })

if (process.argv.includes('--apply')) {
  throw new Error('Mode --apply tidak didukung. Script ini khusus audit read-only.')
}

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

function safePrefixedKey(value) {
  if (typeof value !== 'string' || !value.startsWith('s3/')) return null
  const key = value.slice(3)
  if (
    !key ||
    key.length > 1024 ||
    key.startsWith('/') ||
    key.includes('\\') ||
    /[\\u0000-\\u001f\\u007f]/.test(key) ||
    key.split('/').some(part => !part || part === '.' || part === '..')
  ) return null
  return key
}

async function objectExists(bucket, key) {
  try {
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
    return { exists: true, size: head.ContentLength ?? null, etag: head.ETag ?? null }
  } catch (error) {
    const status = error?.$metadata?.httpStatusCode
    if (status === 404 || error?.name === 'NotFound' || error?.name === 'NoSuchKey') {
      return { exists: false }
    }
    throw error
  }
}

async function main() {
  const queries = [
    { bucket: 'products', sql: 'SELECT image_url AS value, COUNT(*)::int AS refs FROM public.products WHERE image_url LIKE \'s3/%\' GROUP BY image_url' },
    { bucket: 'banners', sql: 'SELECT image_url AS value, COUNT(*)::int AS refs FROM public.banners WHERE image_url LIKE \'s3/%\' GROUP BY image_url' },
    { bucket: 'payment-proofs', sql: 'SELECT payment_proof_url AS value, COUNT(*)::int AS refs FROM public.orders WHERE payment_proof_url LIKE \'s3/%\' GROUP BY payment_proof_url' },
  ]

  console.log('MODE: DRY RUN (READ ONLY)')
  console.log('Tidak ada objek yang disalin/dihapus dan tidak ada database yang diubah.')

  let total = 0
  const summary = { READY_TO_RELOCATE: 0, DESTINATION_EXISTS: 0, SOURCE_MISSING: 0, INVALID_KEY: 0 }
  for (const query of queries) {
    const result = await pool.query(query.sql)
    console.log(`\\n[${query.bucket}] Referensi berprefix s3/: ${result.rows.length}`)
    for (const row of result.rows) {
      total++
      const targetKey = safePrefixedKey(row.value)
      if (!targetKey) {
        summary.INVALID_KEY++
        console.log(`INVALID_KEY refs=${row.refs} value=${JSON.stringify(row.value)}`)
        continue
      }

      const source = await objectExists(buckets[query.bucket], row.value)
      const target = await objectExists(buckets[query.bucket], targetKey)
      let status
      if (!source.exists && target.exists) status = 'TARGET_ONLY'
      else if (!source.exists) status = 'SOURCE_MISSING'
      else if (target.exists) status = 'DESTINATION_EXISTS'
      else status = 'READY_TO_RELOCATE'

      if (status === 'READY_TO_RELOCATE') summary.READY_TO_RELOCATE++
      else if (status === 'DESTINATION_EXISTS' || status === 'TARGET_ONLY') summary.DESTINATION_EXISTS++
      else if (status === 'SOURCE_MISSING') summary.SOURCE_MISSING++

      console.log(JSON.stringify({
        status,
        refs: row.refs,
        source: row.value,
        destination: targetKey,
        sourceBytes: source.size ?? null,
        destinationBytes: target.size ?? null,
      }))
    }
  }

  console.log('\\nRINGKASAN')
  console.log(JSON.stringify({ distinctReferences: total, ...summary }, null, 2))
  console.log('Audit selesai. Tidak ada perubahan yang dilakukan.')
}

try {
  await main()
} finally {
  await pool.end()
}
