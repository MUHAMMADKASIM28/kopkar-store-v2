'use server'

import { createAdminSession, revokeAdminSession } from '@/lib/auth/admin-session'
import { createClient } from '@/lib/supabase/server'

export async function establishAdminSession() {
  return createAdminSession()
}

export async function logoutAdmin() {
  await revokeAdminSession()
  const supabase = await createClient()
  await supabase.auth.signOut()
  return { success: true }
}
