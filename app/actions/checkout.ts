'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { getCustomerSession } from '@/lib/auth/customer-session'

type CheckoutForm = {
  type: string
  payment: string
  address: string
  notes?: string
}

type CheckoutItem = {
  id: string
  qty: number
}

export async function processCheckout(
  _untrustedMemberId: string,
  formData: CheckoutForm,
  items: CheckoutItem[]
) {
  const session = await getCustomerSession()
  if (!session) return { error: 'Sesi login tidak valid. Silakan login kembali.' }

  if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
    return { error: 'Daftar produk tidak valid.' }
  }

  const normalizedItems: CheckoutItem[] = []
  for (const item of items) {
    const id = typeof item?.id === 'string' ? item.id.trim() : ''
    const qty = Number(item?.qty)
    if (!id || !Number.isSafeInteger(qty) || qty < 1 || qty > 1000) {
      return { error: 'Jumlah atau produk pada keranjang tidak valid.' }
    }
    normalizedItems.push({ id, qty })
  }

  if (!formData || !['delivery', 'pickup'].includes(formData.type)) {
    return { error: 'Metode pengiriman tidak valid.' }
  }

  const address = typeof formData.address === 'string' ? formData.address.trim() : ''
  if (formData.type === 'delivery' && !address) {
    return { error: 'Alamat pengiriman wajib diisi.' }
  }

  const paymentAliases: Record<string, string> = {
    cash: 'tunai',
    tunai: 'tunai',
    credit: 'kredit',
    kredit: 'kredit',
    qris: 'qris',
    kopocket: 'kopocket',
  }
  const paymentMethod = paymentAliases[String(formData.payment || '').toLowerCase()]

  if (!paymentMethod) {
    return { error: 'Metode pembayaran tidak valid.' }
  }

  const notes = typeof formData.notes === 'string' ? formData.notes.trim().slice(0, 1000) : ''
  const supabase = createAdminClient()

  const { data, error } = await supabase.rpc('checkout_order', {
    p_member_id: session.memberId,
    p_fulfillment_type: formData.type,
    p_payment_method: paymentMethod,
    p_address: formData.type === 'delivery' ? address : '',
    p_notes: notes,
    p_items: normalizedItems
  })

  if (error) {
    console.error('Checkout Error:', error)
    return { error: error.message || 'Gagal membuat pesanan.' }
  }

  if (!data?.order_no) return { error: 'Respons checkout tidak valid.' }
  return { success: true, orderNo: data.order_no }
}
