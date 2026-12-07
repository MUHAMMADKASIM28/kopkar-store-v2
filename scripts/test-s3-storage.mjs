import { config } from 'dotenv'
import {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { randomUUID } from 'node:crypto'
import { deflateSync } from 'node:zlib'

config({ path: '.env.local' })

const required = [
  'S3_ENDPOINT',
  'S3_REGION',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
  'S3_BUCKET_PRODUCTS',
  'S3_BUCKET_BANNERS',
  'S3_BUCKET_PAYMENT_PROOFS',
  'S3_PUBLIC_URL_PRODUCTS',
  'S3_PUBLIC_URL_BANNERS',
]

const missing = required.filter((key) => !process.env[key])
if (missing.length) {
  console.error('Missing environment variables:', missing.join(', '))
  process.exit(1)
}

// Build a valid 1x1 RGBA PNG so the private payment-proofs bucket
// can enforce its image-only MIME policy during the upload test.
const crcTable = Array.from({ length: 256 }, (_, value) => {
  let crc = value
  for (let bit = 0; bit < 8; bit += 1) {
    crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1
  }
  return crc >>> 0
})

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type)
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const checksum = Buffer.alloc(4)
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])))
  return Buffer.concat([length, typeBuffer, data, checksum])
}

const header = Buffer.alloc(13)
header.writeUInt32BE(1, 0) // width
header.writeUInt32BE(1, 4) // height
header[8] = 8 // bit depth
header[9] = 6 // RGBA color type

const body = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  pngChunk('IHDR', header),
  pngChunk('IDAT', deflateSync(Buffer.from([0, 0, 160, 220, 255, 255]))),
  pngChunk('IEND', Buffer.alloc(0)),
])

const s3 = new S3Client({
  region: process.env.S3_REGION,
  endpoint: process.env.S3_ENDPOINT,
  forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY_ID,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
  },
})

const buckets = [
  process.env.S3_BUCKET_PRODUCTS,
  process.env.S3_BUCKET_BANNERS,
  process.env.S3_BUCKET_PAYMENT_PROOFS,
]

const key = `__kopkar-s3-test__/${randomUUID()}.png`
const uploadedBuckets = []

try {
  for (const bucket of buckets) {
    const isPrivateBucket = bucket === process.env.S3_BUCKET_PAYMENT_PROOFS
    await s3.send(new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: 'image/png',
      CacheControl: isPrivateBucket ? 'private, no-store' : '3600',
    }))
    uploadedBuckets.push(bucket)
    console.log(`${bucket}: UPLOAD OK`)

    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
    if (head.ContentLength !== body.length) {
      throw new Error(`${bucket}: ukuran file tidak cocok`)
    }
    if (bucket === process.env.S3_BUCKET_PAYMENT_PROOFS && head.CacheControl !== 'private, no-store') {
      throw new Error(`${bucket}: Cache-Control bukti pembayaran tidak aman (${head.CacheControl || 'kosong'})`)
    }
    console.log(`${bucket}: HEAD OK (${head.ContentLength} bytes; cache=${head.CacheControl || 'default'})`)

    const result = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
    if (!result.Body) throw new Error(`${bucket}: response download kosong`)
    const downloaded = Buffer.from(await result.Body.transformToByteArray())
    if (!downloaded.equals(body)) {
      throw new Error(`${bucket}: isi file hasil download tidak cocok`)
    }
    console.log(`${bucket}: DOWNLOAD OK`)

    const signedUrl = await getSignedUrl(
      s3,
      new GetObjectCommand({ Bucket: bucket, Key: key }),
      { expiresIn: 300 },
    )
    const response = await fetch(signedUrl)
    if (!response.ok) {
      throw new Error(`${bucket}: signed URL gagal (HTTP ${response.status})`)
    }
    const signedBody = Buffer.from(await response.arrayBuffer())
    if (!signedBody.equals(body)) {
      throw new Error(`${bucket}: isi signed URL tidak cocok`)
    }
    console.log(`${bucket}: SIGNED URL OK`)

    if (!isPrivateBucket) {
      const publicBase = process.env[bucket === process.env.S3_BUCKET_PRODUCTS
        ? 'S3_PUBLIC_URL_PRODUCTS'
        : 'S3_PUBLIC_URL_BANNERS'].replace(/\\/$/, '')
      const publicObjectUrl = `${publicBase}/${key.split('/').map(encodeURIComponent).join('/')}`
      const publicResponse = await fetch(publicObjectUrl)
      if (!publicResponse.ok) {
        throw new Error(`${bucket}: public URL gagal (HTTP ${publicResponse.status}); periksa S3_PUBLIC_URL_${bucket === process.env.S3_BUCKET_PRODUCTS ? 'PRODUCTS' : 'BANNERS'}`)
      }
      const publicBody = Buffer.from(await publicResponse.arrayBuffer())
      if (!publicBody.equals(body)) throw new Error(`${bucket}: isi public URL tidak cocok`)
      console.log(`${bucket}: PUBLIC URL OK`)
    }
  }

  console.log('SEMUA TES STORAGE BERHASIL')
} catch (error) {
  console.error('TES STORAGE GAGAL:', error.name, error.message)
  process.exitCode = 1
} finally {
  for (const bucket of uploadedBuckets.reverse()) {
    try {
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
      console.log(`${bucket}: TEST FILE DELETED`)
    } catch (error) {
      console.error(`${bucket}: GAGAL MENGHAPUS FILE TES:`, error.name, error.message)
      process.exitCode = 1
    }
  }
  s3.destroy()
}
