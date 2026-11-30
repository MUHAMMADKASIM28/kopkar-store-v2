'use server' // 👈 TAMBAHKAN BARIS INI (Sangat Penting!)

import { createAdminClient } from '@/lib/supabase/admin'

// 1. Ambil semua pesanan milik customer
export async function getMyOrders(memberId: string) {
  if (!memberId) return []
  
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('orders')
    .select(`*, order_items (*)`)
    .eq('member_id', memberId)
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Gagal ambil pesanan:', error)
    return []
  }
  return data || []
}

// 2. Ambil satu pesanan spesifik
export async function getOrderByNo(orderNo: string, memberId: string) {
  console.log("1. SERVER MENERIMA:", { orderNo, memberId });
  
  if (!orderNo || !memberId) {
    console.log("❌ GAGAL: orderNo atau memberId kosong!");
    return null;
  }

  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('orders')
    .select(`*, order_items (*)`)
    .eq('order_no', orderNo)
    .eq('member_id', memberId)
    .maybeSingle()

  if (error) {
    console.error('❌ SERVER ERROR:', error)
    return null
  }
  
  console.log("2. HASIL PENCARIAN:", data ? "✅ DITEMUKAN" : "❌ TIDAK DITEMUKAN");
  return data
}

// 3. Upload Bukti Pembayaran
export async function uploadPaymentProof(orderNo: string, memberId: string, file: File) {
  if (!orderNo || !memberId || !file) return { error: 'Data tidak lengkap' }

  const supabase = createAdminClient()
  const ext = (file.name.split(".").pop() || "jpg").toLowerCase()
  const fileName = `bukti_${orderNo}_${Date.now()}.${ext}`

  const { error: uploadErr } = await supabase.storage
    .from("payment-proofs")
    .upload(fileName, file, { cacheControl: "3600", upsert: false })

  if (uploadErr) return { error: uploadErr.message }

  const { data: signedData, error: signErr } = await supabase.storage
    .from("payment-proofs")
    .createSignedUrl(fileName, 60 * 60 * 24 * 365 * 10)

  if (signErr) return { error: signErr.message }

  const { error: dbErr } = await supabase
    .from("orders")
    .update({
      payment_proof_url: signedData.signedUrl,
      payment_status: "pending_verification"
    })
    .eq("order_no", orderNo)
    .eq("member_id", memberId)

  if (dbErr) return { error: dbErr.message }

  return { success: true }
}

// 4. Batalkan Pesanan & Kembalikan Stok
export async function cancelOrder(orderNo: string, memberId: string) {
  const supabase = createAdminClient()
  
  const { data: order } = await supabase
    .from("orders")
    .select("*, order_items(*)")
    .eq("order_no", orderNo)
    .eq("member_id", memberId)
    .single()

  if (!order || order.fulfillment_status !== "pending") {
    return { error: "Pesanan tidak dapat dibatalkan." }
  }

  await supabase.from("orders").update({ fulfillment_status: "cancelled" }).eq("order_no", orderNo)

  for (const item of order.order_items) {
    const { data: prod } = await supabase.from("products").select("stock, name").eq("id", item.product_id).single()
    if (prod) {
      const nextStock = (Number(prod.stock) || 0) + item.qty
      await supabase.from("products").update({ stock: nextStock }).eq("id", item.product_id)
      
      await supabase.from("stock_movements").insert({
        product_id: item.product_id,
        product_name: item.product_name,
        stock_before: prod.stock,
        type: "cancel",
        qty_change: item.qty,
        balance_after: nextStock,
        note: `Pembatalan ${orderNo}`
      })
    }
  }

  return { success: true }
}