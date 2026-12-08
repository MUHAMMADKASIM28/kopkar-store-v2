import { config } from 'dotenv'
import { ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3'

// Read-only inventory of legacy objects under the s3/ prefix.
// This script never deletes, copies, or updates objects or database records.
config({ path: '.env.local' })
config({ path: '.env', override: false })

if (process.argv.includes('--apply') || process.argv.includes('--delete')) {
  throw new Error('Mode penghapusan tidak didukung. Script ini khusus inventaris read-only.')
}

const accessKeyId = process.env.S3_ACCESS_KEY_ID
const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY
if (!accessKeyId || !secretAccessKey) {
  throw new Error('Lengkapi S3_ACCESS_KEY_ID dan S3_SECRET_ACCESS_KEY.')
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

async function inventory(bucket) {
  const objects = []
  let continuationToken

  do {
    const response = await s3.send(new ListObjectsV2Command({
      Bucket: bucket,
      Prefix: 's3/',
      ...(continuationToken ? { ContinuationToken: continuationToken } : {}),
    }))

    for (const object of response.Contents || []) {
      if (typeof object.Key !== 'string' || !object.Key.startsWith('s3/')) continue
      objects.push({
        key: object.Key,
        size: object.Size ?? 0,
        lastModified: object.LastModified?.toISOString() ?? null,
      })
    }

    continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined
    if (response.IsTruncated && !continuationToken) {
      throw new Error('S3 mengindikasikan halaman lanjutan tetapi tidak memberikan continuation token.')
    }
  } while (continuationToken)

  return objects
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(2)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(2)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

async function main() {
  console.log('MODE: DRY RUN (READ ONLY)')
  console.log('Prefix yang diperiksa: s3/')
  console.log('Tidak ada objek yang dihapus, disalin, atau diubah.')

  let grandTotalObjects = 0
  let grandTotalBytes = 0

  for (const [name, bucket] of Object.entries(buckets)) {
    const objects = await inventory(bucket)
    const totalBytes = objects.reduce((sum, object) => sum + object.size, 0)
    grandTotalObjects += objects.length
    grandTotalBytes += totalBytes

    console.log(`\n[${name}] bucket=${bucket}`)
    console.log(`Objek ditemukan: ${objects.length}; total ukuran: ${formatBytes(totalBytes)} (${totalBytes} bytes)`)

    for (const object of objects) {
      console.log(JSON.stringify(object))
    }
  }

  console.log('\nRINGKASAN')
  console.log(JSON.stringify({
    prefix: 's3/',
    totalObjects: grandTotalObjects,
    totalBytes: grandTotalBytes,
    totalSize: formatBytes(grandTotalBytes),
    deletionPerformed: false,
  }, null, 2))
  console.log('Inventaris selesai. Tidak ada perubahan yang dilakukan.')
}

await main()
