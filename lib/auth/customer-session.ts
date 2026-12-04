import 'server-only'

import { cookies } from 'next/headers'
import { createHash } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'

export type CustomerSession = {
  token: string
  memberId: string
  expiresAt: string
}

/**
 * Validate the HTTP-only cookie against the server-side session record.
 * Refresh activity only while the session is within its idle and absolute
 * expiry windows. A confirmed revoked/expired session clears its stale cookie.
 */
export async function getCustomerSession(): Promise<CustomerSession | null> {
  const cookieStore = await cookies()
  const token = cookieStore.get('customer_session')?.value

  if (!token || token.length > 200) return null

  const supabase = createAdminClient()
  // New cookies are 256-bit hex tokens; only their SHA-256 digest is stored.
  // UUID-shaped legacy cookies remain readable during the compatibility window.
  const lookupToken = /^[a-f0-9]{64}$/.test(token)
    ? createHash('sha256').update(token).digest('hex')
    : token
  const { data, error } = await supabase.rpc('touch_customer_session', {
    p_token: lookupToken,
  })

  if (error) {
    // A network/API failure does not prove that the session is invalid.
    // Propagate it so callers can keep the current UI session and retry later.
    console.error('Gagal memvalidasi sesi customer:', error)
    throw new Error('Tidak dapat memverifikasi sesi customer karena koneksi Supabase terganggu.')
  }

  const session = Array.isArray(data) ? data[0] : data
  if (!session?.member_id || !session?.expires_at) {
    // Only clear the cookie when the database successfully confirms that
    // the token is no longer a valid active session.
    cookieStore.delete('customer_session')
    return null
  }

  return {
    token,
    memberId: session.member_id,
    expiresAt: session.expires_at,
  }
}
