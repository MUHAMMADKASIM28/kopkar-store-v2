'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { cookies, headers } from 'next/headers'
import { isIP } from 'node:net'
import { createHash, randomUUID } from 'node:crypto'
import { signAppJwt } from '@/lib/auth/jwt'

export async function loginMember(formData: { no_ang: string, sap: string, nik: string }) {
  const no_ang = formData.no_ang?.trim() ?? ''
  const sap = formData.sap?.trim() ?? ''
  const nik = formData.nik?.trim() ?? ''

  if (!no_ang) return { error: 'Nomor Anggota wajib diisi' }
  if (!sap && !nik) return { error: 'Wajib mengisi salah satu: SAP atau NIK' }

  const requestHeaders = await headers()
  const forwardedFor = requestHeaders.get('x-forwarded-for')?.split(',')[0]?.trim()
  const candidateIp = requestHeaders.get('x-real-ip')?.trim() || forwardedFor || null
  const ipAddress = candidateIp && isIP(candidateIp) ? candidateIp : null

  const supabase = createAdminClient()
  const { data: authResult, error: authError } = await supabase.rpc(
    'authenticate_member_with_rate_limit',
    {
      p_no_ang: no_ang,
      p_sap: sap,
      p_nik: nik,
      p_ip: ipAddress,
    }
  )

  if (authError) {
    console.error('Member authentication error:', authError)
    return { error: 'Layanan login sedang terganggu. Silakan coba kembali.' }
  }

  const result = authResult as {
    blocked?: boolean
    member?: { id: string, nama: string, no_anggota: string } | null
  } | null

  if (result?.blocked) {
    return { error: 'Terlalu banyak percobaan login. Silakan coba kembali setelah 15 menit.' }
  }

  const member = result?.member
  if (!member) {
    return { error: 'Data tidak cocok. Periksa kembali Nomor Anggota dan SAP atau NIK Anda.' }
  }

  // Token acak baru menggantikan seluruh sesi customer pada akun ini.
  const nowSeconds = Math.floor(Date.now() / 1000)
  const token = signAppJwt({
    sub: member.id,
    role: 'customer',
    sid: randomUUID(),
    iat: nowSeconds,
    exp: nowSeconds + 30 * 24 * 60 * 60,
    iss: 'kopkar-store',
    aud: 'kopkar-customer',
  })
  const tokenHash = createHash('sha256').update(token).digest('hex')
  const userAgent = requestHeaders.get('user-agent')

  const { error: sessionError } = await supabase.rpc('create_customer_session', {
    p_member_id: member.id,
    p_token: tokenHash,
    p_user_agent: userAgent,
  })

  if (sessionError) {
    console.error('Session Error:', sessionError)
    return { error: 'Terjadi kesalahan pada server. Gagal membuat sesi.' }
  }

  const cookieStore = await cookies()
  cookieStore.set('customer_session', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 30 * 24 * 60 * 60,
    path: '/',
  })

  return {
    success: true,
    member: {
      id: member.id,
      nama: member.nama,
      no_anggota: member.no_anggota,
    },
  }
}
