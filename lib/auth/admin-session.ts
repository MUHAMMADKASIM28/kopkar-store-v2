import 'server-only'

import { createHash, randomUUID } from 'node:crypto'
import { cookies } from 'next/headers'
import { createAdminClient } from '@/lib/supabase/admin'
import { signAppJwt, verifyAppJwt } from '@/lib/auth/jwt'

const COOKIE_NAME = 'admin_session'
const IDLE_TIMEOUT_MS = 15 * 60 * 1000
const ABSOLUTE_TIMEOUT_SECONDS = 12 * 60 * 60
const TOUCH_INTERVAL_MS = 60 * 1000

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export async function createAdminSession(userId: string): Promise<{ success: boolean; message?: string }> {
  const adminClient = createAdminClient()
  const { data: admin, error: adminError } = await adminClient
    .from('users')
    .select('id, role')
    .eq('id', userId)
    .eq('role', 'admin')
    .maybeSingle()

  if (adminError || !admin) {
    return { success: false, message: 'Akun ini tidak memiliki akses Admin.' }
  }

  const nowSeconds = Math.floor(Date.now() / 1000)
  const sid = randomUUID()
  const token = signAppJwt({
    sub: admin.id,
    role: 'admin',
    sid,
    iat: nowSeconds,
    exp: nowSeconds + ABSOLUTE_TIMEOUT_SECONDS,
    iss: 'kopkar-store',
    aud: 'kopkar-admin',
  })
  const now = new Date(nowSeconds * 1000)
  const expiresAt = new Date((nowSeconds + ABSOLUTE_TIMEOUT_SECONDS) * 1000).toISOString()

  const { error: insertError } = await adminClient
    .from('admin_sessions')
    .upsert({
      user_id: admin.id,
      token_hash: hashToken(token),
      auth_session_id: sid,
      created_at: now.toISOString(),
      last_activity: now.toISOString(),
      expires_at: expiresAt,
      user_agent: null,
    }, { onConflict: 'user_id' })

  if (insertError) {
    console.error('Gagal membuat sesi admin:', insertError)
    return { success: false, message: 'Gagal membuat sesi admin. Silakan coba lagi.' }
  }

  const cookieStore = await cookies()
  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: ABSOLUTE_TIMEOUT_SECONDS,
  })
  return { success: true }
}

export async function getAdminSession() {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value
  if (!token) return null

  const claims = verifyAppJwt(token, 'kopkar-admin')
  if (!claims || claims.role !== 'admin') {
    cookieStore.delete(COOKIE_NAME)
    return null
  }

  const adminClient = createAdminClient()
  const tokenHash = hashToken(token)
  const [
    { data: admin, error: adminError },
    { data: session, error: sessionError },
  ] = await Promise.all([
    adminClient.from('users').select('id').eq('id', claims.sub).eq('role', 'admin').maybeSingle(),
    adminClient.from('admin_sessions')
      .select('user_id, auth_session_id, token_hash, last_activity, expires_at')
      .eq('user_id', claims.sub)
      .eq('token_hash', tokenHash)
      .maybeSingle(),
  ])

  if (adminError || sessionError) {
    console.error('Gagal memeriksa sesi JWT admin:', adminError || sessionError)
    throw new Error('Tidak dapat memverifikasi sesi admin karena koneksi database terganggu.')
  }

  if (!admin || !session || session.user_id !== claims.sub || session.auth_session_id !== claims.sid || session.token_hash !== tokenHash) {
    cookieStore.delete(COOKIE_NAME)
    return null
  }

  const now = Date.now()
  const lastActivity = new Date(session.last_activity).getTime()
  const expiresAt = new Date(session.expires_at).getTime()
  if (
    !Number.isFinite(lastActivity) ||
    !Number.isFinite(expiresAt) ||
    expiresAt <= now ||
    expiresAt <= claims.iat * 1000 ||
    lastActivity <= now - IDLE_TIMEOUT_MS
  ) {
    await adminClient.from('admin_sessions').delete().eq('user_id', claims.sub).eq('token_hash', tokenHash)
    cookieStore.delete(COOKIE_NAME)
    return null
  }

  if (now - lastActivity >= TOUCH_INTERVAL_MS) {
    const { error: touchError } = await adminClient.from('admin_sessions')
      .update({ last_activity: new Date(now).toISOString() })
      .eq('user_id', claims.sub)
      .eq('token_hash', tokenHash)
      .gt('expires_at', new Date(now).toISOString())
    if (touchError) {
      console.error('Gagal memperbarui aktivitas sesi admin:', touchError)
      throw new Error('Tidak dapat memperbarui aktivitas sesi admin karena koneksi database terganggu.')
    }
  }

  return { userId: claims.sub, sessionId: claims.sid }
}

export async function revokeAdminSession() {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value
  if (token) {
    const claims = verifyAppJwt(token, 'kopkar-admin')
    if (claims?.role === 'admin') {
      const adminClient = createAdminClient()
      await adminClient.from('admin_sessions')
        .delete()
        .eq('user_id', claims.sub)
        .eq('token_hash', hashToken(token))
    }
  }
  cookieStore.delete(COOKIE_NAME)
}
