import 'server-only'

import { cookies } from 'next/headers'
import { createAdminClient } from '@/lib/supabase/admin'

export type CustomerSession = {
  token: string
  memberId: string
  expiresAt: string
}

/**
 * Resolve customer identity from the HTTP-only session cookie.
 * Never accept a member ID from a browser as proof of ownership.
 */
export async function getCustomerSession(): Promise<CustomerSession | null> {
  const cookieStore = await cookies()
  const token = cookieStore.get('customer_session')?.value

  if (!token || token.length > 200) return null

  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('sessions')
    .select('token, member_id, expires_at')
    .eq('token', token)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle()

  if (error || !data?.member_id) return null

  return {
    token: data.token,
    memberId: data.member_id,
    expiresAt: data.expires_at,
  }
}
