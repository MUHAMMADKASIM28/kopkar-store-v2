'use server'

import { createHash } from 'node:crypto'
import { headers } from 'next/headers'
import { isIP } from 'node:net'
import { createAdminClient } from '@/lib/supabase/admin'
import { createAdminSession, getAdminSession, revokeAdminSession } from '@/lib/auth/admin-session'
import { hashPassword, verifyPassword } from '@/lib/auth/password'

function sha256(value: string) {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

function getRequestIp(headerValues: Headers) {
  const forwardedFor = headerValues.get('x-forwarded-for')?.split(',')[0]?.trim()
  const candidate = headerValues.get('x-real-ip')?.trim() || forwardedFor || ''
  return candidate && isIP(candidate) ? candidate : null
}

export async function loginAdmin(emailInput: string, password: string) {
  const email = String(emailInput || '').trim().toLowerCase()
  if (!email || email.length > 254 || typeof password !== 'string' || !password || password.length > 256) {
    return { success: false, error: 'Email atau password salah.' }
  }

  const requestHeaders = await headers()
  const ipAddress = getRequestIp(requestHeaders)
  const emailHash = sha256(email)
  const adminClient = createAdminClient()

  const { data: blocked, error: blockError } = await adminClient.rpc('is_admin_login_blocked', {
    p_email_hash: emailHash,
    p_ip: ipAddress,
  })
  if (blockError) {
    console.error('Admin login rate limit check failed:', blockError)
    return { success: false, error: 'Layanan login sedang terganggu. Silakan coba kembali.' }
  }
  if (blocked === true) {
    return { success: false, error: 'Terlalu banyak percobaan login. Silakan coba kembali setelah 15 menit.' }
  }

  const { data: admin, error: adminError } = await adminClient
    .from('users')
    .select('id, email, name, role, password_hash')
    .eq('email', email)
    .eq('role', 'admin')
    .maybeSingle()

  if (adminError) {
    console.error('Gagal mengambil akun Admin:', adminError)
    return { success: false, error: 'Layanan login sedang terganggu. Silakan coba kembali.' }
  }

  let valid = false
  if (admin?.password_hash?.startsWith('bcrypt$')) {
    // Existing accounts are migrated once from the bcrypt hash already stored by Supabase Auth.
    const { data: legacyValid, error: legacyError } = await adminClient.rpc('verify_admin_legacy_password', {
      p_user_id: admin.id,
      p_password: password,
    })
    if (legacyError) {
      console.error('Legacy Admin password migration failed:', legacyError)
      return { success: false, error: 'Layanan login sedang terganggu. Silakan coba kembali.' }
    }
    valid = legacyValid === true
    if (valid) {
      const upgradedHash = await hashPassword(password)
      const { error: upgradeError } = await adminClient
        .from('users')
        .update({ password_hash: upgradedHash })
        .eq('id', admin.id)
        .eq('password_hash', admin.password_hash)
      if (upgradeError) {
        console.error('Gagal memperbarui hash password Admin:', upgradeError)
        return { success: false, error: 'Password berhasil diverifikasi, tetapi sesi gagal disiapkan. Silakan coba kembali.' }
      }
    }
  } else if (admin?.password_hash) {
    valid = await verifyPassword(password, admin.password_hash)
  }

  const { error: attemptError } = await adminClient.rpc('record_admin_login_attempt', {
    p_email_hash: emailHash,
    p_ip: ipAddress,
    p_success: valid,
  })
  if (attemptError) {
    console.error('Gagal mencatat percobaan login Admin:', attemptError)
    return { success: false, error: 'Layanan login sedang terganggu. Silakan coba kembali.' }
  }

  if (!valid || !admin) {
    return { success: false, error: 'Email atau password salah.' }
  }

  const sessionResult = await createAdminSession(admin.id)
  if (!sessionResult.success) {
    return { success: false, error: sessionResult.message || 'Gagal membuat sesi Admin.' }
  }

  return {
    success: true,
    user: { id: admin.id, name: admin.name || admin.email, email: admin.email, role: 'admin' as const },
  }
}

export async function logoutAdmin() {
  await revokeAdminSession()
  return { success: true }
}

export async function refreshAdminActivity(): Promise<boolean> {
  const session = await getAdminSession()
  return Boolean(session)
}
