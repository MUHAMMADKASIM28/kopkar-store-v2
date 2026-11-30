'use server'

import { createAdminClient } from '@/lib/supabase/admin'

export async function processCheckout(
  memberId: string,
  formData: { type: string, payment: string, address: string, notes: string },
  items: any[]
) {
  if (!memberId) return { error: 'Sesi login tidak valid' }
  
  // Sesuaikan nama metode pembayaran dari UI ke Database
  const paymentMethod = formData.payment === 'cash' ? 'tunai' : formData.payment === 'credit' ? 'kopocket' : formData.payment

  const supabase = createAdminClient()

  // Panggil fungsi RPC yang baru kita buat
  const { data, error } = await supabase.rpc('checkout_order', {
    p_member_id: memberId,
    p_fulfillment_type: formData.type === 'pickup' ? 'pickup' : 'delivery',
    p_payment_method: paymentMethod,
    p_address: formData.address,
    p_notes: formData.notes,
    p_items: items.map(item => ({ id: item.id, qty: item.qty }))
  })

  if (error) {
    console.error('Checkout Error:', error)
    return { error: error.message }
  }

  return { success: true, orderNo: data.order_no }
}