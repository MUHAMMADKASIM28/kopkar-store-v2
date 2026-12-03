'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { cookies, headers } from 'next/headers'

export async function loginMember(formData: { no_ang: string, sap: string, nik: string }) {
  const { no_ang, sap, nik } = formData

  if (!no_ang) return { error: 'Nomor Anggota wajib diisi' }
  if (!sap && !nik) return { error: 'Wajib mengisi salah satu: SAP atau NIK' }

  const supabase = createAdminClient()

  const { data: member, error } = await supabase
    .from('members')
    .select('id, nama, no_anggota, sap, nik')
    .eq('no_anggota', no_ang)
    .single()

  if (error || !member) {
    return { error: 'Data tidak cocok. Periksa kembali Nomor Anggota Anda.' }
  }

  const isSapValid = sap !== '' && member.sap === sap
  const isNikValid = nik !== '' && member.nik === nik

  if (!isSapValid && !isNikValid) {
    return { error: 'Data tidak cocok. Periksa kembali SAP atau NIK Anda.' }
  }

  // Token acak baru menggantikan seluruh sesi customer pada akun ini.
  const token = crypto.randomUUID()
  const requestHeaders = await headers()
  const userAgent = requestHeaders.get('user-agent')

  const { error: sessionError } = await supabase.rpc('create_customer_session', {
    p_member_id: member.id,
    p_token: token,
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
