'use server'

import { createHash } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { cookies } from 'next/headers'
import { getCustomerSession } from '@/lib/auth/customer-session'
import { getAdminSession, revokeAdminSession } from '@/lib/auth/admin-session'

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
      console.error('Gagal mengambil profil admin:', error)
      throw new Error('Tidak dapat memuat profil admin karena koneksi database terganggu.')
    }
    if (admin) return { ...admin, type: 'admin' }
  }

  const customerSession = await getCustomerSession()
  if (!customerSession) return null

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
  if (!member) return null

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

export async function refreshCustomerActivity(): Promise<boolean> {
  const session = await getCustomerSession()
  return Boolean(session)
}

export async function logoutUser() {
  await revokeAdminSession()
  const cookieStore = await cookies()
  for (const cookie of cookieStore.getAll()) {
    if (cookie.name.startsWith('sb-') && cookie.name.includes('-auth-token')) {
      cookieStore.delete(cookie.name)
    }
  }
  const token = cookieStore.get('customer_session')?.value
  if (token) {
    const adminClient = createAdminClient()
    const sessionToken = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token)
      ? token // Legacy UUID session token.
      : createHash('sha256').update(token).digest('hex')
    await adminClient.from('sessions').delete().eq('token', sessionToken)
    cookieStore.delete('customer_session')
  }
}
