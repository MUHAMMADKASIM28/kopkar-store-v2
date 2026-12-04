'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { createAdminSession, getAdminSession, revokeAdminSession } from '@/lib/auth/admin-session'
import { headers, cookies } from 'next/headers'
import { isIP } from 'node:net'

export async function loginAdmin(email: string, password: string) {
  const cleanEmail = String(email || '').trim().toLowerCase()
  const cleanPassword = String(password || '')
  if (!cleanEmail || !cleanPassword || cleanEmail.length > 254 || cleanPassword.length > 1024) {
    return { success: false, message: 'Email atau password salah.' }
  }

  const requestHeaders = await headers()
  const forwardedFor = requestHeaders.get('x-forwarded-for')?.split(',')[0]?.trim()
  const candidateIp = requestHeaders.get('x-real-ip')?.trim() || forwardedFor || null
  const ipAddress = candidateIp && isIP(candidateIp) ? candidateIp : null

  const db = createAdminClient()
  const { data, error } = await db.rpc('authenticate_admin_with_rate_limit', {
    p_email: cleanEmail,
    p_password: cleanPassword,
    p_ip: ipAddress,
  })
  if (error) {
    console.error('Admin credential verification failed:', error)
    return { success: false, message: 'Layanan login sedang terganggu. Silakan coba kembali.' }
  }

  const result = data as { blocked?: boolean; user?: { id: string; email: string; name: string | null; role: string } | null } | null
  if (result?.blocked) {
    return { success: false, message: 'Terlalu banyak percobaan login. Silakan coba kembali setelah 15 menit.' }
  }
  if (!result?.user || result.user.role !== 'admin') {
    return { success: false, message: 'Email atau password salah.' }
  }

  const session = await createAdminSession(result.user.id)
  if (!session.success) {
    return { success: false, message: session.message || 'Gagal membuat sesi admin.' }
  }
  return { success: true }
}

export async function logoutAdmin() {
  await revokeAdminSession()
  const cookieStore = await cookies()
  for (const cookie of cookieStore.getAll()) {
    if (cookie.name.startsWith('sb-') && cookie.name.includes('-auth-token')) {
      cookieStore.delete(cookie.name)
    }
  }
  return { success: true }
}

export async function refreshAdminActivity(): Promise<boolean> {
  const session = await getAdminSession()
  return Boolean(session)
}
