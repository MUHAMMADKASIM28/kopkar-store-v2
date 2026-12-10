import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import dotenv from 'dotenv'

dotenv.config({ path: '.env.local' })
dotenv.config()

const databaseUrl = process.env.DATABASE_URL
const email = String(process.env.BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase()
const name = String(process.env.BOOTSTRAP_ADMIN_NAME || '').trim()
const password = String(process.env.BOOTSTRAP_ADMIN_PASSWORD || '')

if (!databaseUrl) {
  console.error('DATABASE_URL wajib diatur.')
  process.exit(1)
}
if (!/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(email) ||
    email.length > 254 || !name || name.length > 120 ||
    password.length < 16 || password.length > 1024) {
  console.error('Isi BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_NAME, dan BOOTSTRAP_ADMIN_PASSWORD (minimal 16 karakter).')
  process.exit(1)
}

const pool = new Pool({ connectionString: databaseUrl, max: 1, connectionTimeoutMillis: 5000 })
const client = await pool.connect()
let committed = false

try {
  await client.query('BEGIN')
  await client.query(
    'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
    ['kopkar-store:first-admin-bootstrap'],
  )

  const existingAdmin = await client.query(
    "SELECT 1 FROM public.users WHERE role = 'admin' LIMIT 1",
  )
  if (existingAdmin.rowCount) {
    throw new Error('Bootstrap ditolak: akun admin sudah tersedia.')
  }

  const existingEmail = await client.query(
    'SELECT 1 FROM public.users WHERE lower(email) = $1 LIMIT 1',
    [email],
  )
  if (existingEmail.rowCount) {
    throw new Error('Bootstrap ditolak: email sudah digunakan.')
  }

  const id = randomUUID()
  await client.query(
    "INSERT INTO public.users (id, email, name, role) VALUES ($1::uuid, $2, $3, 'admin')",
    [id, email, name],
  )
  await client.query(
    `INSERT INTO public.admin_credentials (user_id, password_hash, updated_at)
     VALUES ($1::uuid, extensions.crypt($2, extensions.gen_salt('bf', 12)), now())`,
    [id, password],
  )

  await client.query('COMMIT')
  committed = true
  console.log(`Admin pertama berhasil dibuat: ${email}`)
} catch (error) {
  if (!committed) {
    try { await client.query('ROLLBACK') } catch {}
  }
  console.error(error instanceof Error ? error.message : 'Bootstrap admin gagal.')
  process.exitCode = 1
} finally {
  client.release()
  await pool.end()
}
