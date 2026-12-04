'use server'

import { getAdminSession } from '@/lib/auth/admin-session'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { attachPaymentProofSignedUrl } from '@/lib/storage/payment-proof'

async function requireActiveAdmin() {
  const session = await getAdminSession()
  if (!session) return null
  return createAdminClient()
}

export async function assertAdminSession() {
  const adminClient = await requireActiveAdmin()
  return adminClient
    ? { success: true }
    : { success: false, error: 'Sesi admin tidak valid. Silakan login kembali.' }
}

export async function getAdminOrders() {
  const adminClient = await requireActiveAdmin()
  if (!adminClient) return { success: false, error: 'Sesi admin tidak valid. Silakan login kembali.' }

  const { data, error } = await adminClient
    .from('orders')
    .select('*')
    .order('created_at', { ascending: false })

  if (error) return { success: false, error: 'Gagal memuat pesanan.' }
  return { success: true, data: await Promise.all((data || []).map(attachPaymentProofSignedUrl)) }
}

export async function getAdminOrderItems(orderNo: string) {
  const adminClient = await requireActiveAdmin()
  if (!adminClient) return { success: false, error: 'Sesi admin tidak valid. Silakan login kembali.' }
  const safeOrderNo = String(orderNo || '').trim()
  if (!safeOrderNo || safeOrderNo.length > 80) return { success: false, error: 'Nomor pesanan tidak valid.' }

  const { data, error } = await adminClient
    .from('order_items')
    .select('*')
    .eq('order_no', safeOrderNo)

  if (error) return { success: false, error: 'Gagal memuat detail item pesanan.' }
  return { success: true, data: data || [] }
}

export async function updateAdminOrderStatus(
  orderNo: string,
  fulfillmentStatus: string | null,
  paymentStatus: string | null
) {
  const session = await getAdminSession()
  if (!session) return { success: false, error: 'Sesi admin tidak valid. Silakan login kembali.' }

  const safeOrderNo = String(orderNo || '').trim()
  const allowedFulfillment = ['pending', 'processing', 'shipped', 'completed', 'cancelled']
  const allowedPayment = ['unpaid', 'pending_verification', 'paid', 'rejected']

  if (
    !safeOrderNo ||
    safeOrderNo.length > 80 ||
    (fulfillmentStatus !== null && !allowedFulfillment.includes(fulfillmentStatus)) ||
    (paymentStatus !== null && !allowedPayment.includes(paymentStatus)) ||
    (fulfillmentStatus === null && paymentStatus === null)
  ) {
    return { success: false, error: 'Data perubahan status tidak valid.' }
  }

  // Gunakan sesi Supabase admin milik pengguna agar pemeriksaan is_admin_user() pada RPC tetap berlaku.
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('admin_update_order', {
    p_order_no: safeOrderNo,
    p_fulfillment_status: fulfillmentStatus,
    p_payment_status: paymentStatus,
  })

  if (error) return { success: false, error: error.message || 'Gagal memperbarui status.' }
  if (!data?.success) return { success: false, error: data?.error || 'Perubahan status ditolak.' }
  return { success: true, data }
}
