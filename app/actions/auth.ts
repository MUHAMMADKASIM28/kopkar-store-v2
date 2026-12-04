'use server'

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { cookies } from 'next/headers'
import { createHash } from 'node:crypto'
import { getCustomerSession } from '@/lib/auth/customer-session'
import { getAdminSession, revokeAdminSession } from '@/lib/auth/admin-session'

export async function getCurrentUser() {
  // 1. Cek Admin (Supabase Auth).
  // AuthSessionMissingError normal untuk customer yang tidak memakai Supabase Auth.
  // Error autentikasi lainnya tetap dilempar agar gangguan jaringan tidak dianggap logout.
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()

  if (authError && authError.name !== 'AuthSessionMissingError') {
    console.error('Gagal memeriksa autentikasi admin:', authError)
    throw new Error('Koneksi ke layanan autentikasi terganggu. Sesi akan diperiksa kembali.')
  }

  if (user) {
    const adminSession = await getAdminSession()
    if (adminSession) {
      const { data: adminData, error: adminDataError } = await supabase
        .from('users')
        .select('id, email, name, role')
        .eq('id', user.id)
        .eq('role', 'admin')
        .single()

      if (adminDataError) {
        console.error('Gagal mengambil profil admin:', adminDataError)
        throw new Error('Tidak dapat memuat profil admin karena koneksi database terganggu.')
      }

      if (adminData) return { ...adminData, type: 'admin' }
    }
  }

  // 2. Cek Customer melalui helper sesi terpusat.
  const customerSession = await getCustomerSession()
  if (customerSession) {
    const adminClient = createAdminClient()
    const { data: member, error: memberError } = await adminClient
      .from('members')
      .select('id, nama, no_anggota, unit_kerja, bulan_tahun_masuk')
      .eq('id', customerSession.memberId)
      .maybeSingle()

    if (memberError) {
      console.error('Gagal mengambil profil customer:', memberError)
      throw new Error('Tidak dapat memuat profil customer karena koneksi database terganggu.')
    }

    if (member) {
      return {
        id: member.id,
        name: member.nama,
        no_anggota: member.no_anggota,
        unit_kerja: member.unit_kerja,
        bulan_tahun_masuk: member.bulan_tahun_masuk,
        role: 'customer',
        type: 'customer',
      }
    }
  }

  return null
}

export async function refreshCustomerActivity(): Promise<boolean> {
  const session = await getCustomerSession()
  return Boolean(session)
}

export async function logoutUser() {
  await revokeAdminSession()
  const supabase = await createClient()
  await supabase.auth.signOut({ scope: 'local' })

  const cookieStore = await cookies()
  const token = cookieStore.get('customer_session')?.value

  if (token) {
    const adminClient = createAdminClient()
    const sessionToken = /^[a-f0-9]{64}$/.test(token)
      ? createHash('sha256').update(token).digest('hex')
      : token // UUID-shaped legacy sessions remain revocable during migration.
    await adminClient.from('sessions').delete().eq('token', sessionToken)
    cookieStore.delete('customer_session')
  }
}
