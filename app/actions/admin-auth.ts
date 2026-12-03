'use server'

import { createAdminSession, getAdminSession, revokeAdminSession } from '@/lib/auth/admin-session'
import { createClient } from '@/lib/supabase/server'

export async function establishAdminSession() {
  return createAdminSession()
}

export async function logoutAdmin() {
  await revokeAdminSession()
  const supabase = await createClient()
  await supabase.auth.signOut({ scope: 'local' })
  return { success: true }
}

export async function refreshAdminActivity(): Promise<boolean> {
  const session = await getAdminSession()
  return Boolean(session)
}
