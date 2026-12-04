import 'server-only'

import { createHash, randomBytes } from 'node:crypto'
import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

const COOKIE_NAME = 'admin_session'
const IDLE_TIMEOUT_MS = 15 * 60 * 1000
const ABSOLUTE_TIMEOUT_MS = 12 * 60 * 60 * 1000
const TOUCH_INTERVAL_MS = 60 * 1000

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

function getAuthSessionId(accessToken?: string | null): string | null {
  if (!accessToken) return null
  try {
    const payload = JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64url').toString('utf8'))
    return typeof payload.session_id === 'string' && payload.session_id.length <= 64
      ? payload.session_id
      : null
  } catch {
    return null
  }
}

export async function createAdminSession(): Promise<{ success: boolean; message?: string }> {
  const supabase = await createClient()
  const { data: authData } = await supabase.auth.getUser()
  let user = authData.user

  // Setelah sesi idle berakhir, token Supabase pada cookie bisa sedang kedaluwarsa.
  // Coba perbarui sekali agar login berikutnya tidak gagal hanya karena cookie lama.
  if (!user) {
    const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession()
    if (!refreshError && refreshed.user) user = refreshed.user
  }

  if (!user) {
    return {
      success: false,
      message: 'Sesi autentikasi belum siap. Silakan coba masuk kembali.',
    }
  }

  const { data: { session: authSession } } = await supabase.auth.getSession()
  const authSessionId = getAuthSessionId(authSession?.access_token)
  if (!authSessionId) {
    return { success: false, message: 'Sesi autentikasi belum siap. Silakan coba masuk kembali.' }
  }

  const adminClient = createAdminClient()
  const { data: admin, error: adminError } = await adminClient
    .from('users')
    .select('id, role')
    .eq('id', user.id)
    .eq('role', 'admin')
    .maybeSingle()

  if (adminError || !admin) {
    await supabase.auth.signOut({ scope: 'local' })
    return { success: false, message: 'Akun ini tidak memiliki akses Admin.' }
  }

  const token = randomBytes(32).toString('hex')
  const now = new Date()
  const expiresAt = new Date(now.getTime() + ABSOLUTE_TIMEOUT_MS).toISOString()
  const cookieStore = await cookies()

  const { error: insertError } = await adminClient
    .from('admin_sessions')
    .upsert({
      user_id: user.id,
      token_hash: hashToken(token),
      auth_session_id: authSessionId,
      created_at: now.toISOString(),
      last_activity: now.toISOString(),
      expires_at: expiresAt,
      user_agent: null,
    }, { onConflict: 'user_id' })

  if (insertError) {
    console.error('Gagal membuat sesi admin:', insertError)
    return { success: false, message: 'Gagal membuat sesi admin. Silakan coba lagi.' }
  }

  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: ABSOLUTE_TIMEOUT_MS / 1000,
  })

  return { success: true }
}

export async function getAdminSession() {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null

  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError) {
    console.error('Gagal memverifikasi autentikasi admin:', authError)
    throw new Error('Tidak dapat memverifikasi sesi admin karena koneksi Supabase terganggu.')
  }
  if (!user) {
    cookieStore.delete(COOKIE_NAME)
    return null
  }

  const { data: { session: authSession } } = await supabase.auth.getSession()
  const authSessionId = getAuthSessionId(authSession?.access_token)
  if (!authSessionId) {
    cookieStore.delete(COOKIE_NAME)
    return null
  }

  const adminClient = createAdminClient()
  const [
    { data: admin, error: adminError },
    { data: session, error: sessionError },
  ] = await Promise.all([
    adminClient
      .from('users')
      .select('id')
      .eq('id', user.id)
      .eq('role', 'admin')
      .maybeSingle(),
    adminClient
      .from('admin_sessions')
      .select('user_id, auth_session_id, last_activity, expires_at')
      .eq('user_id', user.id)
      .eq('auth_session_id', authSessionId)
      .eq('token_hash', hashToken(token))
      .maybeSingle(),
  ])

  if (adminError || sessionError) {
    console.error('Gagal memeriksa sesi admin di database:', adminError || sessionError)
    throw new Error('Tidak dapat memverifikasi sesi admin karena koneksi database terganggu.')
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
    await adminClient.from('admin_sessions').delete().eq('user_id', user.id).eq('token_hash', hashToken(token))
    cookieStore.delete(COOKIE_NAME)
    return null
  }

  if (now - lastActivity >= TOUCH_INTERVAL_MS) {
    const { error: touchError } = await adminClient
      .from('admin_sessions')
      .update({ last_activity: new Date(now).toISOString() })
      .eq('user_id', user.id)
      .eq('token_hash', hashToken(token))
      .gt('expires_at', new Date(now).toISOString())

    if (touchError) {
      // Keep the session valid for this request; retry activity update next time.
      // A failed heartbeat must not be treated as a revoked/expired session.
      console.error('Gagal memperbarui aktivitas sesi admin:', touchError)
      throw new Error('Tidak dapat memperbarui aktivitas sesi admin karena koneksi database terganggu.')
    }
  }

  return { userId: user.id }
}

export async function revokeAdminSession() {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value

  if (token && /^[a-f0-9]{64}$/.test(token)) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (user) {
      const adminClient = createAdminClient()
      await adminClient
        .from('admin_sessions')
        .delete()
        .eq('user_id', user.id)
        .eq('token_hash', hashToken(token))
    }
  }

  cookieStore.delete(COOKIE_NAME)
}
