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
 * Every authenticated server request refreshes activity only while the
 * session is within its 30-minute idle window and 30-day absolute lifetime.
 */
export async function getCustomerSession(): Promise<CustomerSession | null> {
  const cookieStore = await cookies()
  const token = cookieStore.get('customer_session')?.value

  if (!token || token.length > 200) return null

  const supabase = createAdminClient()
  const { data, error } = await supabase.rpc('touch_customer_session', {
    p_token: token,
  })

  const session = Array.isArray(data) ? data[0] : data
  if (error || !session?.member_id || !session?.expires_at) return null

  return {
    token,
    memberId: session.member_id,
    expiresAt: session.expires_at,
  }
}
