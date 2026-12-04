import 'server-only'

import { cookies } from 'next/headers'
import { createAdminClient } from '@/lib/supabase/admin'
import { createAppJwt, hashAppToken, verifyAppJwt } from '@/lib/auth/jwt'

const COOKIE_NAME = 'admin_session'
const IDLE_TIMEOUT_MS = 15 * 60 * 1000
const TOUCH_INTERVAL_MS = 60 * 1000

export async function createAdminSession(userId: string): Promise<{ success: boolean; message?: string }> {
  const { token, maxAgeSeconds, expiresAt, sid } = createAppJwt(userId, 'admin')
  const tokenHash = hashAppToken(token)
  const now = new Date().toISOString()

  const adminClient = createAdminClient()
  const { data: admin, error: adminError } = await adminClient
    .from('users')
    .select('id')
    .eq('id', userId)
    .eq('role', 'admin')
    .maybeSingle()

  if (adminError || !admin) {
    return { success: false, message: 'Akun ini tidak memiliki akses Admin.' }
  }

  // One row per Admin account: a new login atomically replaces the previous device.
  const { error: sessionError } = await adminClient
    .from('admin_sessions')
    .upsert({
      user_id: userId,
      token_hash: tokenHash,
      session_id: sid,
      auth_session_id: null,
      created_at: now,
      last_activity: now,
      expires_at: expiresAt,
      user_agent: null,
    }, { onConflict: 'user_id' })

  if (sessionError) {
    console.error('Gagal membuat sesi JWT Admin:', sessionError)
    return { success: false, message: 'Gagal membuat sesi Admin. Silakan coba kembali.' }
  }

  const cookieStore = await cookies()
  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeSeconds,
  })

  return { success: true }
}

export async function getAdminSession(): Promise<{ userId: string; sessionId: string } | null> {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value
  const claims = verifyAppJwt(token, 'admin')
  if (!token || !claims) {
    if (token) cookieStore.delete(COOKIE_NAME)
    return null
  }

  const tokenHash = hashAppToken(token)
  const adminClient = createAdminClient()
  const [
    { data: admin, error: adminError },
    { data: session, error: sessionError },
  ] = await Promise.all([
    adminClient
      .from('users')
      .select('id')
      .eq('id', claims.sub)
      .eq('role', 'admin')
      .maybeSingle(),
    adminClient
      .from('admin_sessions')
      .select('user_id, token_hash, session_id, last_activity, expires_at')
      .eq('user_id', claims.sub)
      .eq('token_hash', tokenHash)
      .eq('session_id', claims.sid)
      .maybeSingle(),
  ])

  if (adminError || sessionError) {
    console.error('Gagal memeriksa sesi JWT Admin:', adminError || sessionError)
    throw new Error('Tidak dapat memverifikasi sesi Admin karena koneksi database terganggu.')
  }

  if (!admin || !session) {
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
    lastActivity <= now - IDLE_TIMEOUT_MS
  ) {
    const { error } = await adminClient
      .from('admin_sessions')
      .delete()
      .eq('user_id', claims.sub)
      .eq('token_hash', tokenHash)
      .eq('session_id', claims.sid)
    if (error) {
      console.error('Gagal mencabut sesi Admin yang kedaluwarsa:', error)
      throw new Error('Tidak dapat memperbarui status sesi Admin.')
    }
    cookieStore.delete(COOKIE_NAME)
    return null
  }

  if (now - lastActivity >= TOUCH_INTERVAL_MS) {
    const { error } = await adminClient
      .from('admin_sessions')
      .update({ last_activity: new Date(now).toISOString() })
      .eq('user_id', claims.sub)
      .eq('token_hash', tokenHash)
      .eq('session_id', claims.sid)
      .gt('expires_at', new Date(now).toISOString())
    if (error) {
      console.error('Gagal memperbarui aktivitas Admin:', error)
      throw new Error('Tidak dapat memperbarui aktivitas sesi Admin karena koneksi database terganggu.')
    }
  }

  return { userId: claims.sub, sessionId: claims.sid }
}

export async function revokeAdminSession() {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value
  try {
    const claims = verifyAppJwt(token, 'admin')
    if (token && claims) {
      const { error } = await createAdminClient()
        .from('admin_sessions')
        .delete()
        .eq('user_id', claims.sub)
        .eq('token_hash', hashAppToken(token))
        .eq('session_id', claims.sid)
      if (error) console.error('Gagal mencabut sesi Admin:', error)
    }
  } catch (error) {
    // Always clear this browser's cookie, even when the database is unavailable.
    console.error('Logout Admin tidak dapat dikonfirmasi ke database:', error)
  } finally {
    cookieStore.delete(COOKIE_NAME)
  }
}
