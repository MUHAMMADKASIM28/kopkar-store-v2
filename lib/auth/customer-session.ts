import 'server-only'

import { createHash } from 'node:crypto'
import { cookies } from 'next/headers'
import { createAdminClient } from '@/lib/supabase/admin'
import { verifyAppJwt } from '@/lib/auth/jwt'

export type CustomerSession = {
  token: string
  memberId: string
  expiresAt: string
}

/**
 * Validate the signed customer JWT and its hashed server-side session record.
 * UUID-shaped legacy cookies are supported temporarily for existing sessions.
 */
export async function getCustomerSession(): Promise<CustomerSession | null> {
  const cookieStore = await cookies()
  const token = cookieStore.get('customer_session')?.value
  if (!token || token.length > 4096) return null

  const claims = verifyAppJwt(token, 'kopkar-customer')
  const isLegacyToken = !claims && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token)
  if ((!claims || claims.role !== 'customer') && !isLegacyToken) {
    cookieStore.delete('customer_session')
    return null
  }

  const lookupToken = claims
    ? createHash('sha256').update(token).digest('hex')
    : token
  const supabase = createAdminClient()
  const { data, error } = await supabase.rpc('touch_customer_session', {
    p_token: lookupToken,
  })

  if (error) {
    console.error('Gagal memvalidasi sesi customer:', error)
    throw new Error('Tidak dapat memverifikasi sesi customer karena koneksi Supabase terganggu.')
  }

  const session = Array.isArray(data) ? data[0] : data
  if (!session?.member_id || !session?.expires_at || (claims && session.member_id !== claims.sub)) {
    cookieStore.delete('customer_session')
    return null
  }

  return {
    token,
    memberId: session.member_id,
    expiresAt: session.expires_at,
  }
}
