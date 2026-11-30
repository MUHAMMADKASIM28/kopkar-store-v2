'use server'

import { createAdminClient } from '@/lib/supabase/admin'

export async function getCartAction(member_id: string) {
  if (!member_id) return []

  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('carts')
    .select('cart_json')
    .eq('member_id', member_id)
    .maybeSingle()

  if (error || !data) return []
  
  // Pastikan formatnya array
  return Array.isArray(data.cart_json) ? data.cart_json : []
}

export async function saveCartAction(member_id: string, cartItems: any[]) {
  if (!member_id) return { error: 'Unauthorized' }

  const supabase = createAdminClient()
  
  // Upsert: Jika belum ada, buat baru. Jika sudah ada, update.
  const { error } = await supabase
    .from('carts')
    .upsert({ 
      member_id: member_id, 
      cart_json: cartItems,
      updated_at: new Date().toISOString()
    })

  if (error) {
    console.error('Gagal simpan cart:', error)
    return { error: error.message }
  }
  
  return { success: true }
}

export async function clearCartAction(member_id: string) {
  if (!member_id) return { error: 'Unauthorized' }

  const supabase = createAdminClient()
  await supabase
    .from('carts')
    .upsert({ 
      member_id: member_id, 
      cart_json: [],
      updated_at: new Date().toISOString()
    })
    
  return { success: true }
}