'use server'

import { getAdminSession } from '@/lib/auth/admin-session'
import { createAdminClient } from '@/lib/supabase/admin'

export async function getAdminDashboardOrders() {
  const session = await getAdminSession()
  if (!session) return { success: false, error: 'Sesi admin tidak valid.' }
  const client = createAdminClient()
  const { data: admin, error: adminError } = await client.from('users').select('id')
    .eq('id', session.userId).eq('role', 'admin').maybeSingle()
  if (adminError || !admin) return { success: false, error: 'Akses Admin ditolak.' }

  const [{ data: recentOrders, error: recentError }, { data: allOrders, error: allError }] = await Promise.all([
    client.from('orders').select('*').order('created_at', { ascending: false }).limit(5),
    client.from('orders').select('total, fulfillment_status, payment_status, created_at'),
  ])
  if (recentError || allError) {
    console.error('Gagal memuat dashboard admin:', recentError || allError)
    return { success: false, error: 'Gagal memuat ringkasan dashboard.' }
  }
  return { success: true, recentOrders: recentOrders || [], allOrders: allOrders || [] }
}
