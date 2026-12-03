import 'server-only'

import { cookies } from 'next/headers'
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
  const { data, error } = await supabase.rpc('touch_customer_session', {
    p_token: token,
  })

  if (error) {
    console.error('Gagal memvalidasi sesi customer:', error)
    return null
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
