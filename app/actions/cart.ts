'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { getCustomerSession } from '@/lib/auth/customer-session'

export async function getCartAction(_untrustedMemberId?: string) {
  const session = await getCustomerSession()
  if (!session) return []

  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('carts')
    .select('cart_json')
    .eq('member_id', session.memberId)
    .maybeSingle()

  if (error || !data) return []
  return Array.isArray(data.cart_json) ? data.cart_json : []
}

export async function saveCartAction(_untrustedMemberId: string, cartItems: unknown[]) {
  const session = await getCustomerSession()
  if (!session) return { error: 'Sesi login tidak valid' }
  if (!Array.isArray(cartItems) || cartItems.length > 100) {
    return { error: 'Data keranjang tidak valid' }
  }

  const supabase = createAdminClient()
  const { error } = await supabase
    .from('carts')
    .upsert({
      member_id: session.memberId,
      cart_json: cartItems,
      updated_at: new Date().toISOString()
    }, { onConflict: 'member_id' })

  if (error) {
    console.error('Gagal simpan cart:', error)
    return { error: 'Gagal menyimpan keranjang' }
  }

  return { success: true }
}

export async function clearCartAction(_untrustedMemberId: string) {
  const session = await getCustomerSession()
  if (!session) return { error: 'Sesi login tidak valid' }

  const supabase = createAdminClient()
  const { error } = await supabase
    .from('carts')
    .upsert({
      member_id: session.memberId,
      cart_json: [],
      updated_at: new Date().toISOString()
    }, { onConflict: 'member_id' })

  if (error) return { error: 'Gagal mengosongkan keranjang' }
  return { success: true }
}
