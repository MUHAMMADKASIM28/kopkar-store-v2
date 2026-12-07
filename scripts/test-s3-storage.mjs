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

config({ path: '.env.local' })

const required = [
  'S3_ENDPOINT',
  'S3_REGION',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
  'S3_BUCKET_PRODUCTS',
  'S3_BUCKET_BANNERS',
  'S3_BUCKET_PAYMENT_PROOFS',
]

const missing = required.filter((key) => !process.env[key])
if (missing.length) {
  console.error('Missing environment variables:', missing.join(', '))
  process.exit(1)
}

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

const body = Buffer.from('Kopkar Store temporary S3 integration test')
const key = `__kopkar-s3-test__/${randomUUID()}.txt`
const uploadedBuckets = []

try {
  for (const bucket of buckets) {
    await s3.send(new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: 'text/plain',
    }))
    uploadedBuckets.push(bucket)
    console.log(`${bucket}: UPLOAD OK`)

    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
    if (head.ContentLength !== body.length) {
      throw new Error(`${bucket}: ukuran file tidak cocok`)
    }
    console.log(`${bucket}: HEAD OK (${head.ContentLength} bytes)`)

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
