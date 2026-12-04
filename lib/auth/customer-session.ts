import 'server-only'

import { cookies } from 'next/headers'
import { createAdminClient } from '@/lib/supabase/admin'
import { hashAppToken, verifyAppJwt } from '@/lib/auth/jwt'

export type CustomerSession = {
  token: string
  memberId: string
  sessionId: string
  expiresAt: string
}

/**
 * Customer JWT is verified cryptographically and then checked against the
 * one-active-session row. The database stores only SHA-256(token), never JWT.
 */
export async function getCustomerSession(): Promise<CustomerSession | null> {
  const cookieStore = await cookies()
  const token = cookieStore.get('customer_session')?.value
  const claims = verifyAppJwt(token, 'customer')

  if (!token || !claims) {
    if (token) cookieStore.delete('customer_session')
    return null
  }

  const supabase = createAdminClient()
  const { data, error } = await supabase.rpc('touch_customer_jwt_session', {
    p_token_hash: hashAppToken(token),
    p_session_id: claims.sid,
  })

  if (error) {
    console.error('Gagal memvalidasi sesi customer:', error)
    throw new Error('Tidak dapat memverifikasi sesi customer karena koneksi database terganggu.')
  }

  const session = Array.isArray(data) ? data[0] : data
  if (!session?.member_id || !session?.expires_at || session.member_id !== claims.sub) {
    cookieStore.delete('customer_session')
    return null
  }

  return {
    token,
    memberId: claims.sub,
    sessionId: claims.sid,
    expiresAt: session.expires_at,
  }
}
