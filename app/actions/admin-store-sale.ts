'use server'

import { getAdminSession } from '@/lib/auth/admin-session'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'

async function getAdminIdentity() {
  const session = await getAdminSession()
  if (!session) return null
  const adminClient = createAdminClient()
  const { data: admin, error } = await adminClient.from('users')
    .select('id, email').eq('id', session.userId).eq('role', 'admin').maybeSingle()
  if (error || !admin) return null
  return { session, admin }
}

export async function getAdminStoreSaleData() {
  const identity = await getAdminIdentity()
  if (!identity) return { success: false, error: 'Sesi admin tidak valid.' }
  const client = createAdminClient()
  const [{ data: products, error: productError }, { data: discounts, error: discountError }] = await Promise.all([
    client.from('products').select('*').eq('is_active', true).order('name'),
    client.from('discounts').select('*').eq('is_active', true),
  ])
  if (productError || discountError) {
    console.error('Gagal memuat data penjualan toko:', productError || discountError)
    return { success: false, error: 'Gagal memuat produk dan promo.' }
  }
  return { success: true, products: products || [], discounts: discounts || [] }
}

export async function recordAdminStoreSale(input: {
  orderNo: string
  paymentMethod: string
  notes: string
  customerName: string
  memberNo: string
  sap: string
  nik: string
  discountNote: string
  items: Array<{ product_id: string; qty: number; price: number }>
  transactionDate: string
}) {
  const identity = await getAdminIdentity()
  if (!identity) return { success: false, error: 'Sesi admin tidak valid.' }

  const orderNo = String(input.orderNo || '').trim()
  const paymentMethod = String(input.paymentMethod || '')
  const allowedPayments = ['tunai', 'qris', 'kopocket', 'kredit']
  const date = String(input.transactionDate || '')
  const items = Array.isArray(input.items) ? input.items : []
  if (!/^ORD-OFF-[A-Za-z0-9-]{6,50}$/.test(orderNo) ||
      !allowedPayments.includes(paymentMethod) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      items.length < 1 || items.length > 100 ||
      items.some(item => !item || typeof item.product_id !== 'string' ||
        !item.product_id.trim() || !Number.isInteger(Number(item.qty)) ||
        Number(item.qty) < 1 || Number(item.qty) > 100000)) {
    return { success: false, error: 'Data transaksi toko tidak valid.' }
  }

  const notes = String(input.notes || '').slice(0, 1000)
  const customerName = String(input.customerName || '').trim().slice(0, 150)
  const memberNo = String(input.memberNo || '').trim().slice(0, 80)
  const sap = String(input.sap || '').trim().slice(0, 80)
  const nik = String(input.nik || '').trim().slice(0, 80)
  if (paymentMethod === 'kredit' && (!customerName || !memberNo)) {
    return { success: false, error: 'Nama dan nomor anggota wajib diisi untuk transaksi kredit.' }
  }

  // Preserve the database function's is_admin_user() authorization check using
  // the current authenticated Admin cookie; prices are recalculated in SQL.
  const supabase = await createClient()
  const { error } = await supabase.rpc('record_manual_sale_atomic', {
    p_order_no: orderNo,
    p_user_email: 'toko@offline.local',
    p_user_name: customerName || 'Pelanggan Toko',
    p_payment_method: paymentMethod,
    p_payment_status: paymentMethod === 'kredit' ? 'unpaid' : 'paid',
    p_notes: notes || '-',
    p_member_no: paymentMethod === 'kredit' ? memberNo : '-',
    p_sap: paymentMethod === 'kredit' ? sap || '-' : '-',
    p_nik: paymentMethod === 'kredit' ? nik || '-' : '-',
    p_discount_note: String(input.discountNote || '').slice(0, 500),
    p_admin_email: identity.admin.email || 'admin',
    p_items: items.map(item => ({ product_id: item.product_id, qty: Number(item.qty) })),
    p_transaction_date: date,
  })
  if (error) {
    console.error('RPC penjualan toko gagal:', error)
    return {
      success: false,
      error: error.code === 'PGRST202'
        ? 'Fungsi transaksi aman belum tersedia. Hubungi administrator; transaksi tidak disimpan.'
        : error.message || 'Transaksi toko gagal disimpan.',
    }
  }
  return { success: true }
}
