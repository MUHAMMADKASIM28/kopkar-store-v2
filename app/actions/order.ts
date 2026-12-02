'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { getCustomerSession } from '@/lib/auth/customer-session'
import { randomUUID } from 'crypto'

// Parameter memberId dipertahankan sementara agar pemanggil lama tidak rusak.
// Kepemilikan selalu ditentukan dari cookie sesi yang diverifikasi server.
export async function getMyOrders(_untrustedMemberId?: string) {
  const session = await getCustomerSession()
  if (!session) return []

  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('orders')
    .select('*, order_items (*)')
    .eq('member_id', session.memberId)
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Gagal ambil pesanan:', error)
    return []
  }
  return data || []
}

export async function getOrderByNo(orderNo: string, _untrustedMemberId?: string) {
  const session = await getCustomerSession()
  if (!session || !orderNo) return null

  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('orders')
    .select('*, order_items (*)')
    .eq('order_no', orderNo)
    .eq('member_id', session.memberId)
    .maybeSingle()

  if (error) {
    console.error('Gagal mengambil detail pesanan:', error)
    return null
  }
  return data
}

export async function uploadPaymentProof(
  orderNo: string,
  _untrustedMemberId: string,
  file: File
) {
  const session = await getCustomerSession()
  if (!session || !orderNo || !file) return { error: 'Sesi atau data tidak valid.' }

  const allowedTypes: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  }
  const extension = allowedTypes[file.type]
  if (!extension || file.size <= 0 || file.size > 5 * 1024 * 1024) {
    return { error: 'Bukti pembayaran harus berupa JPG, PNG, atau WebP maksimal 5 MB.' }
  }

  const supabase = createAdminClient()
  const { data: order, error: orderError } = await supabase
    .from('orders')
    .select('order_no, payment_method, payment_status, fulfillment_status, payment_proof_url')
    .eq('order_no', orderNo)
    .eq('member_id', session.memberId)
    .maybeSingle()

  if (orderError || !order) return { error: 'Pesanan tidak ditemukan.' }
  if (!['qris', 'kopocket'].includes(order.payment_method)) {
    return { error: 'Bukti pembayaran hanya berlaku untuk QRIS dan Kopocket.' }
  }
  if (order.fulfillment_status !== 'pending') {
    return { error: 'Pesanan sudah diproses dan tidak dapat mengubah bukti pembayaran.' }
  }
  if (!['unpaid', 'rejected', 'pending_verification'].includes(order.payment_status)) {
    return { error: order.payment_status === 'paid' ? 'Pesanan ini sudah lunas.' : 'Status pembayaran tidak mengizinkan perubahan bukti.' }
  }

  // Periksa signature file agar ekstensi/MIME palsu tidak langsung diterima.
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  const isPng = bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
  const isWebp = bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
  if (!(isJpeg || isPng || isWebp)) {
    return { error: 'Format isi file bukti pembayaran tidak valid.' }
  }

  // Simpan bukti di root bucket dengan nama yang mudah dikenali dari nomor pesanan.
  // Karakter di luar huruf, angka, garis bawah, dan tanda hubung dibuang.
  const safeOrderNo = order.order_no.replace(/[^a-zA-Z0-9_-]/g, '')
  // Gunakan nama unik agar bukti yang sedang diverifikasi tidak tertimpa sebelum perubahan database berhasil.
  const fileName = `bukti-${safeOrderNo}-${randomUUID()}.${extension}`
  const { error: uploadErr } = await supabase.storage
    .from('payment-proofs')
    .upload(fileName, file, {
      cacheControl: '3600',
      upsert: true,
      contentType: file.type,
    })

  if (uploadErr) return { error: 'Gagal mengunggah bukti pembayaran.' }

  const { data: signedData, error: signErr } = await supabase.storage
    .from('payment-proofs')
    .createSignedUrl(fileName, 60 * 60 * 24 * 365)

  if (signErr || !signedData?.signedUrl) {
    await supabase.storage.from('payment-proofs').remove([fileName])
    return { error: 'Gagal menyiapkan bukti pembayaran.' }
  }

  const { data: dbData, error: dbErr } = await supabase
    .from('orders')
    .update({
      payment_proof_url: signedData.signedUrl,
      payment_status: 'pending_verification'
    })
    .eq('order_no', orderNo)
    .eq('member_id', session.memberId)
    .eq('payment_status', order.payment_status)
    .eq('fulfillment_status', 'pending')
    .select('order_no')
    .maybeSingle()

  if (dbErr || !dbData) {
    await supabase.storage.from('payment-proofs').remove([fileName])
    return { error: 'Status pesanan berubah. Muat ulang halaman lalu coba kembali.' }
  }

  // Hapus bukti sebelumnya hanya setelah URL bukti baru berhasil tersimpan.
  if (order.payment_proof_url) {
    try {
      const oldUrl = new URL(order.payment_proof_url)
      const marker = '/storage/v1/object/sign/payment-proofs/'
      const markerIndex = oldUrl.pathname.indexOf(marker)
      if (markerIndex >= 0) {
        const oldPath = decodeURIComponent(oldUrl.pathname.slice(markerIndex + marker.length))
        if (oldPath && oldPath !== fileName) {
          await supabase.storage.from('payment-proofs').remove([oldPath])
        }
      }
    } catch (cleanupError) {
      console.error('Gagal membersihkan bukti pembayaran lama:', cleanupError)
    }
  }

  return { success: true }
}

export async function cancelOrder(orderNo: string, _untrustedMemberId?: string) {
  const session = await getCustomerSession()
  if (!session) return { error: 'Sesi login tidak valid.' }
  if (!orderNo) return { error: 'Nomor pesanan tidak valid.' }

  const supabase = createAdminClient()
  const { data, error } = await supabase.rpc('cancel_customer_order', {
    p_order_no: orderNo,
    p_member_id: session.memberId,
  })

  if (error) {
    console.error('Gagal membatalkan pesanan:', error)
    return { error: error.message || 'Pesanan tidak dapat dibatalkan.' }
  }
  if (!data?.success) return { error: data?.error || 'Pesanan tidak dapat dibatalkan.' }
  return { success: true }
}
