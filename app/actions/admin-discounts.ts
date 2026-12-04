'use server'

import { randomUUID } from 'node:crypto'
import { getAdminSession } from '@/lib/auth/admin-session'
import { createAdminClient } from '@/lib/supabase/admin'

async function getAuthorizedAdminClient() {
  const session = await getAdminSession()
  if (!session) return null
  const client = createAdminClient()
  const { data: admin, error } = await client.from('users').select('id')
    .eq('id', session.userId).eq('role', 'admin').maybeSingle()
  if (error || !admin) return null
  return client
}

export async function getAdminDiscountData() {
  const client = await getAuthorizedAdminClient()
  if (!client) return { success: false, error: 'Sesi admin tidak valid.' }
  const [{ data: products, error: productError }, { data: discounts, error: discountError }] = await Promise.all([
    client.from('products').select('id, name, price, is_active').order('name', { ascending: true }),
    client.from('discounts').select('*').order('created_at', { ascending: false }),
  ])
  if (productError || discountError) {
    console.error('Gagal memuat data diskon:', productError || discountError)
    return { success: false, error: 'Gagal memuat data diskon dan produk.' }
  }
  return { success: true, products: products || [], discounts: discounts || [] }
}

export async function saveAdminDiscount(input: {
  id: string | null
  name: string
  type: 'percent' | 'fixed'
  value: number
  scope: 'all' | 'selected_products'
  product_ids: string[] | null
  start_date: string | null
  end_date: string | null
  is_active: boolean
}) {
  const client = await getAuthorizedAdminClient()
  if (!client) return { success: false, error: 'Sesi admin tidak valid.' }
  const name = String(input.name || '').trim()
  const type = input.type === 'fixed' ? 'fixed' : 'percent'
  const value = Number(input.value)
  const scope = input.scope === 'selected_products' ? 'selected_products' : 'all'
  const ids = Array.isArray(input.product_ids) ? [...new Set(input.product_ids.map((id) => String(id).trim()).filter(Boolean))] : null
  const startDate = input.start_date ? String(input.start_date) : null
  const endDate = input.end_date ? String(input.end_date) : null

  if (!name || name.length > 120 || !Number.isFinite(value) || value <= 0 ||
      (type === 'percent' && value > 100) ||
      (scope === 'selected_products' && (!ids || ids.length === 0)) ||
      (startDate && !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) ||
      (endDate && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) ||
      (startDate && endDate && startDate > endDate)) {
    return { success: false, error: 'Data diskon tidak valid.' }
  }

  if (scope === 'selected_products') {
    const { data: matched, error } = await client.from('products').select('id').in('id', ids || [])
    if (error || (matched || []).length !== ids?.length) {
      return { success: false, error: 'Satu atau beberapa produk diskon tidak ditemukan.' }
    }
  }

  const payload = { name, type, value, scope, product_ids: scope === 'all' ? null : ids,
    start_date: startDate, end_date: endDate, is_active: Boolean(input.is_active) }
  const { error } = input.id
    ? await client.from('discounts').update(payload).eq('id', input.id)
    : await client.from('discounts').insert({ id: 'DISC-' + randomUUID(), ...payload })
  if (error) {
    console.error('Gagal menyimpan diskon:', error)
    return { success: false, error: 'Gagal menyimpan diskon.' }
  }
  return { success: true }
}

export async function deleteAdminDiscount(id: string) {
  const client = await getAuthorizedAdminClient()
  if (!client) return { success: false, error: 'Sesi admin tidak valid.' }
  const safeId = String(id || '').trim()
  if (!safeId || safeId.length > 100) return { success: false, error: 'ID diskon tidak valid.' }
  const [{ data: items, error: itemError }, { data: orders, error: orderError }] = await Promise.all([
    client.from('order_items').select('order_no').eq('discount_id', safeId).limit(1),
    client.from('orders').select('order_no').eq('discount_id', safeId).limit(1),
  ])
  if (itemError || orderError) return { success: false, error: 'Gagal memeriksa riwayat penggunaan diskon.' }
  const deactivated = (items?.length || 0) > 0 || (orders?.length || 0) > 0
  const result = deactivated
    ? await client.from('discounts').update({ is_active: false }).eq('id', safeId)
    : await client.from('discounts').delete().eq('id', safeId)
  if (result.error) {
    console.error('Gagal menghapus diskon:', result.error)
    return { success: false, error: 'Gagal menghapus atau menonaktifkan diskon.' }
  }
  return { success: true, deactivated }
}
