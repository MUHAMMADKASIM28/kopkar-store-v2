import { config } from 'dotenv'
import {
  DeleteObjectsCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3'

// Deletes only the three legacy objects explicitly audited and approved.
// Refuses to proceed if the current s3/ inventory differs from the approved list.
config({ path: '.env.local' })
config({ path: '.env', override: false })

const apply = process.argv.includes('--apply')
const approved = {
  products: ['s3/produk_5fdea2c6-bb09-40e0-8851-864fe425fa68.jpg'],
  banners: ['s3/banner_58d1d4f6-b584-4714-8ab9-0bbd2332d086.png'],
  'payment-proofs': ['s3/bukti-ORD-ON-261207-279285-2e2f5b9d-f61e-4b45-90d8-879cf8b756dd.png'],
}
const buckets = {
  products: process.env.S3_BUCKET_PRODUCTS,
  banners: process.env.S3_BUCKET_BANNERS,
  'payment-proofs': process.env.S3_BUCKET_PAYMENT_PROOFS,
}

const accessKeyId = process.env.S3_ACCESS_KEY_ID
const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY
if (!accessKeyId || !secretAccessKey) {
  throw new Error('Lengkapi S3_ACCESS_KEY_ID dan S3_SECRET_ACCESS_KEY.')
}
for (const [name, bucket] of Object.entries(buckets)) {
  if (!bucket) throw new Error(`Environment bucket untuk ${name} belum diatur.`)
}
if (new Set(Object.values(buckets)).size !== 3) {
  throw new Error('Nama bucket harus unik; proses dibatalkan untuk mencegah salah target.')
}

const s3 = new S3Client({
  region: process.env.S3_REGION || 'auto',
  ...(process.env.S3_ENDPOINT ? { endpoint: process.env.S3_ENDPOINT } : {}),
  forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
  credentials: { accessKeyId, secretAccessKey },
})

async function listLegacyKeys(bucket) {
  const keys = []
  let continuationToken
  do {
    const page = await s3.send(new ListObjectsV2Command({
      Bucket: bucket,
      Prefix: 's3/',
      ...(continuationToken ? { ContinuationToken: continuationToken } : {}),
    }))
    for (const item of page.Contents || []) {
      if (typeof item.Key === 'string' && item.Key.startsWith('s3/')) keys.push(item.Key)
    }
    continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined
    if (page.IsTruncated && !continuationToken) {
      throw new Error('S3 tidak memberikan continuation token untuk halaman berikutnya.')
    }
  } while (continuationToken)
  return keys.sort()
}

function assertExactInventory(name, actual) {
  const expected = [...approved[name]].sort()
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `Inventaris bucket ${name} berubah. Expected=${JSON.stringify(expected)} Actual=${JSON.stringify(actual)}. Tidak ada objek yang dihapus.`,
    )
  }
}

async function main() {
  console.log(`MODE: ${apply ? 'APPLY - DELETE' : 'DRY RUN - READ ONLY'}`)
  console.log('Target hanya tiga key yang telah diaudit dan disetujui.')
  console.log('Tidak ada objek di root bucket atau referensi database yang disentuh.')

  for (const name of Object.keys(buckets)) {
    const bucket = buckets[name]
    const keys = await listLegacyKeys(bucket)
    assertExactInventory(name, keys)
    console.log(`\\n[${name}] bucket=${bucket}; objek cocok: ${keys.length}`)
    for (const key of keys) console.log(`  ${key}`)
  }

  if (!apply) {
    console.log('Dry run selesai. Untuk menghapus hanya daftar di atas, jalankan: npm run storage:cleanup:legacy-s3 -- --apply')
    return
  }

  for (const name of Object.keys(buckets)) {
    const bucket = buckets[name]
    // Re-list immediately before deletion and refuse any inventory drift.
    const keys = await listLegacyKeys(bucket)
    assertExactInventory(name, keys)
    if (keys.length === 0) continue

    const deletion = await s3.send(new DeleteObjectsCommand({
      Bucket: bucket,
      Delete: { Objects: keys.map(Key => ({ Key })), Quiet: false },
    }))
    if (deletion.Errors?.length) {
      throw new Error(`S3 melaporkan kegagalan penghapusan di bucket ${name}: ${JSON.stringify(deletion.Errors)}`)
    }

    const remaining = await listLegacyKeys(bucket)
    if (remaining.length !== 0) {
      throw new Error(`Verifikasi gagal: objek prefix s3/ masih tersisa di bucket ${name}: ${JSON.stringify(remaining)}`)
    }
    console.log(`BERHASIL DIHAPUS DAN DIVERIFIKASI: ${name} (${keys.length} objek)`)
  }

  console.log('SELESAI: ketiga objek legacy yang disetujui telah dihapus; prefix s3/ kosong di ketiga bucket.')
}

await main()
