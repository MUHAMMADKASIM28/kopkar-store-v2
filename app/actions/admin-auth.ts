'use server'

import { prisma } from '@/lib/db/prisma'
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
  const windowStart = new Date(Date.now() - 15 * 60 * 1000)

  try {
    const result = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'admin-email:' + cleanEmail}, 0))::text`
      if (ipAddress) {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'admin-ip:' + ipAddress}, 0))::text`
      }

      const emailFailures = await tx.adminLoginAttempt.count({
        where: { email: { equals: cleanEmail, mode: 'insensitive' }, success: false, attemptedAt: { gte: windowStart } },
      })
      const ipFailures = ipAddress
        ? await tx.adminLoginAttempt.count({
            where: { ipAddress, success: false, attemptedAt: { gte: windowStart } },
          })
        : 0

      if (emailFailures >= 5 || ipFailures >= 20) return { blocked: true, user: null }

      const candidates = await tx.$queryRaw<Array<{
        id: string; email: string; name: string | null; role: string; valid: boolean;
      }>>`
        SELECT u.id, u.email, u.name, u.role,
               (extensions.crypt(${cleanPassword}, c.password_hash) = c.password_hash) AS valid
        FROM public.users u
        JOIN public.admin_credentials c ON c.user_id = u.id
        WHERE lower(u.email) = ${cleanEmail} AND u.role = 'admin'
        LIMIT 1
      `
      const candidate = candidates[0]
      const valid = Boolean(candidate?.valid)
      await tx.$executeRaw`
        INSERT INTO public.admin_login_attempts(email, ip_address, success)
        VALUES (${cleanEmail}, ${ipAddress}::inet, ${valid})
      `
      return {
        blocked: false,
        user: valid ? {
          id: candidate.id, email: candidate.email, name: candidate.name, role: candidate.role,
        } : null,
      }
    })

    if (result.blocked) {
      return { success: false, message: 'Terlalu banyak percobaan login. Silakan coba kembali setelah 15 menit.' }
    }
    if (!result.user || result.user.role !== 'admin') {
      return { success: false, message: 'Email atau password salah.' }
    }

    const session = await createAdminSession(result.user.id)
    if (!session.success) {
      return { success: false, message: session.message || 'Gagal membuat sesi admin.' }
    }
    return { success: true }
  } catch (error) {
    console.error('Admin credential verification failed:', error)
    return { success: false, message: 'Layanan login sedang terganggu. Silakan coba kembali.' }
  }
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
  return Boolean(await getAdminSession())
}
