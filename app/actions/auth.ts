'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { cookies } from 'next/headers'
import { getCustomerSession } from '@/lib/auth/customer-session'
import { getAdminSession, revokeAdminSession } from '@/lib/auth/admin-session'
import { hashAppToken } from '@/lib/auth/jwt'

export async function getCurrentUser() {
  const adminSession = await getAdminSession()
  if (adminSession) {
    const adminClient = createAdminClient()
    const { data: admin, error } = await adminClient
      .from('users')
      .select('id, email, name, role')
      .eq('id', adminSession.userId)
      .eq('role', 'admin')
      .maybeSingle()

    if (error) {
      console.error('Gagal mengambil profil Admin:', error)
      throw new Error('Tidak dapat memuat profil Admin karena koneksi database terganggu.')
    }
    if (admin) return { ...admin, type: 'admin' as const }
  }

  const customerSession = await getCustomerSession()
  if (customerSession) {
    const adminClient = createAdminClient()
    const { data: member, error } = await adminClient
      .from('members')
      .select('id, nama, no_anggota, unit_kerja, bulan_tahun_masuk')
      .eq('id', customerSession.memberId)
      .maybeSingle()

    if (error) {
      console.error('Gagal mengambil profil Customer:', error)
      throw new Error('Tidak dapat memuat profil Customer karena koneksi database terganggu.')
    }

    if (member) {
      return {
        id: member.id,
        name: member.nama,
        no_anggota: member.no_anggota,
        unit_kerja: member.unit_kerja,
        bulan_tahun_masuk: member.bulan_tahun_masuk,
        role: 'customer' as const,
        type: 'customer' as const,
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

  const cookieStore = await cookies()
  const token = cookieStore.get('customer_session')?.value
  if (token) {
    const adminClient = createAdminClient()
    const { error } = await adminClient
      .from('sessions')
      .delete()
      .eq('token', hashAppToken(token))
    if (error) {
      console.error('Gagal mencabut sesi Customer:', error)
      throw new Error('Sesi belum berhasil dicabut dari server. Periksa koneksi lalu coba kembali.')
    }
  }

  cookieStore.delete('customer_session')
  return { success: true }
}
