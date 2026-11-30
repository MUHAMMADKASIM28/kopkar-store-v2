'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { cookies } from 'next/headers'

export async function loginMember(formData: { no_ang: string, sap: string, nik: string }) {
  const { no_ang, sap, nik } = formData

  if (!no_ang) return { error: 'Nomor Anggota wajib diisi' }
  if (!sap && !nik) return { error: 'Wajib mengisi salah satu: SAP atau NIK' }

  // Gunakan Admin Client agar bisa menembus RLS (karena customer belum login)
  const supabase = createAdminClient()

  // 1. Cari member berdasarkan Nomor Anggota
  const { data: member, error } = await supabase
    .from('members')
    .select('id, nama, no_anggota, sap, nik')
    .eq('no_anggota', no_ang)
    .single()

  // 2. Validasi kecocokan
  if (error || !member) {
    return { error: 'Data tidak cocok. Periksa kembali Nomor Anggota Anda.' }
  }

  // Cek apakah SAP atau NIK yang diinput cocok dengan database
  const isSapValid = sap !== "" && member.sap === sap
  const isNikValid = nik !== "" && member.nik === nik

  if (!isSapValid && !isNikValid) {
    return { error: 'Data tidak cocok. Periksa kembali SAP atau NIK Anda.' }
  }

  // 3. Buat Sesi Token
  const token = crypto.randomUUID() // Generate token unik
  const expiresAt = new Date()
  expiresAt.setDate(expiresAt.getDate() + 30) // Sesi berlaku 30 hari

  // 4. Simpan sesi ke database
  const { error: sessionError } = await supabase
    .from('sessions')
    .insert({
      token: token,
      member_id: member.id,
      expires_at: expiresAt.toISOString()
    })

  if (sessionError) {
    console.error('Session Error:', sessionError)
    return { error: 'Terjadi kesalahan pada server. Gagal membuat sesi.' }
  }

  // 5. Set HTTP-Only Cookie (Aman, tidak bisa dicuri JS)
  const cookieStore = await cookies()
  cookieStore.set('customer_session', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 30 * 24 * 60 * 60, // 30 hari dalam detik
    path: '/'
  })

  return { 
    success: true, 
    member: { 
      id: member.id, 
      nama: member.nama, 
      no_anggota: member.no_anggota 
    } 
  }
}