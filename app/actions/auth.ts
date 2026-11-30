'use server'

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { cookies } from 'next/headers'

export async function getCurrentUser() {
  // 1. Cek Admin (Supabase Auth)
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (user) {
    const { data: adminData } = await supabase
      .from('users')
      .select('id, email, name, role')
      .eq('id', user.id)
      .single()
    
    if (adminData) {
      return { ...adminData, type: 'admin' }
    }
  }

    // 2. Cek Customer (Custom Cookie)
  const cookieStore = await cookies()
  const token = cookieStore.get('customer_session')?.value

  if (token) {
    const adminClient = createAdminClient()
    const { data: session } = await adminClient
      .from('sessions')
      .select('member_id, expires_at, members(id, nama, no_anggota, unit_kerja, bulan_tahun_masuk)')
      .eq('token', token)
      .single()

    // Cek apakah sesi masih valid (belum expired)
    if (session && new Date(session.expires_at) > new Date()) {
      // 👇 TAMBAHKAN BARIS INI UNTUK MEMAKSA TYPESCRIPT MENGENALI OBJEKNYA
      const member = session.members as any 

      if (member) {
        return { 
          id: member.id, 
          name: member.nama, 
          no_anggota: member.no_anggota,
          unit_kerja: member.unit_kerja,
          bulan_tahun_masuk: member.bulan_tahun_masuk,
          role: 'customer',
          type: 'customer' 
        }
      }
    }
  }

  return null
}

export async function logoutUser() {
  const supabase = await createClient()
  
  // Logout Admin
  await supabase.auth.signOut()

  // Logout Customer
  const cookieStore = await cookies()
  const token = cookieStore.get('customer_session')?.value

  if (token) {
    const adminClient = createAdminClient()
    await adminClient.from('sessions').delete().eq('token', token)
    cookieStore.delete('customer_session')
  }
}