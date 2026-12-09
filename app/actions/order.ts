'use server'

import { uploadStorageObject, deleteStorageObject } from '@/lib/storage/service'
import { prisma } from '@/lib/db/prisma'
import { getCustomerSession } from '@/lib/auth/customer-session'
import { randomUUID } from 'node:crypto'
import { attachPaymentProofSignedUrl, getPaymentProofPath } from '@/lib/storage/payment-proof'
import { hasValidImageSignature } from '@/lib/storage/validation'

function toOrderRecord(order: any) {
  return {
    order_no: order.orderNo,
    member_id: order.memberId,
    user_email: order.userEmail,
    user_name: order.userName,
    fulfillment_type: order.fulfillmentType,
    payment_method: order.paymentMethod,
    payment_status: order.paymentStatus,
    fulfillment_status: order.fulfillmentStatus,
    subtotal: order.subtotal,
    discount_id: order.discountId,
    discount_amount: order.discountAmount,
    total: order.total,
    address: order.address,
    notes: order.notes,
    payment_proof_url: order.paymentProofUrl,
    created_at: order.createdAt.toISOString(),
    updated_at: order.updatedAt.toISOString(),
    member_no: order.memberNo,
    sap: order.sap,
    nik: order.nik,
    transaction_date: order.transactionDate?.toISOString() ?? null,
    order_items: (order.items || []).map((item: any) => ({
      id: item.id, order_no: item.orderNo, product_id: item.productId,
      product_name: item.productName, unit: item.unit, price: item.price,
      qty: item.qty, subtotal: item.subtotal, discount_id: item.discountId,
      discount_name: item.discountName, discount_amount: item.discountAmount,
    })),
  }
}

// Parameter memberId dipertahankan agar pemanggil lama tidak rusak.
// Kepemilikan selalu ditentukan dari cookie sesi yang diverifikasi server.
export async function getMyOrders(_untrustedMemberId?: string) {
  const session = await getCustomerSession()
  if (!session) return []
  try {
    const orders = await prisma.order.findMany({
      where: { memberId: session.memberId },
      include: { items: true },
      orderBy: { createdAt: 'desc' },
    })
    return Promise.all(orders.map(order => attachPaymentProofSignedUrl(toOrderRecord(order))))
  } catch (error) {
    console.error('Gagal ambil pesanan:', error)
    return []
  }
}

export async function getOrderByNo(orderNo: string, _untrustedMemberId?: string) {
  const session = await getCustomerSession()
  const safeOrderNo = String(orderNo || '').trim()
  if (!session || !safeOrderNo || safeOrderNo.length > 80) return null
  try {
    const order = await prisma.order.findFirst({
      where: { orderNo: safeOrderNo, memberId: session.memberId },
      include: { items: true },
    })
    return order ? attachPaymentProofSignedUrl(toOrderRecord(order)) : null
  } catch (error) {
    console.error('Gagal mengambil detail pesanan:', error)
    return null
  }
}

export async function uploadPaymentProof(
  orderNo: string,
  _untrustedMemberId: string,
  file: File
) {
  const session = await getCustomerSession()
  const safeOrderNo = String(orderNo || '').trim()
  if (!session || !safeOrderNo || safeOrderNo.length > 80 || !(file instanceof File)) {
    return { error: 'Sesi atau data tidak valid.' }
  }

  const allowedTypes: Record<string, string> = {
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  }
  const extension = allowedTypes[file.type]
  if (!extension || file.size <= 0 || file.size > 5 * 1024 * 1024) {
    return { error: 'Bukti pembayaran harus berupa JPG, PNG, atau WebP maksimal 5 MB.' }
  }

  const order = await prisma.order.findFirst({
    where: { orderNo: safeOrderNo, memberId: session.memberId },
    select: {
      orderNo: true, paymentMethod: true, paymentStatus: true,
      fulfillmentStatus: true, paymentProofUrl: true,
    },
  })
  if (!order) return { error: 'Pesanan tidak ditemukan.' }
  if (!['qris', 'kopocket'].includes(order.paymentMethod)) {
    return { error: 'Bukti pembayaran hanya berlaku untuk QRIS dan Kopocket.' }
  }
  if (order.fulfillmentStatus !== 'pending') {
    return { error: 'Pesanan sudah diproses dan tidak dapat mengubah bukti pembayaran.' }
  }
  if (!['unpaid', 'rejected', 'pending_verification'].includes(order.paymentStatus)) {
    return { error: order.paymentStatus === 'paid' ? 'Pesanan ini sudah lunas.' : 'Status pembayaran tidak mengizinkan perubahan bukti.' }
  }

  if (!(await hasValidImageSignature(file))) {
    return { error: 'Format isi file bukti pembayaran tidak valid.' }
  }

  const safeName = order.orderNo.replace(/[^a-zA-Z0-9_-]/g, '')
  const fileName = `bukti-${safeName}-${randomUUID()}.${extension}`
  let uploadedKey = ''
  try {
    const uploaded = await uploadStorageObject('payment-proofs', fileName, file, {
      cacheControl: 'private, no-store', contentType: file.type,
    })
    uploadedKey = uploaded.key
  } catch (error) {
    console.error('Gagal mengunggah bukti pembayaran:', error)
    return { error: 'Gagal mengunggah bukti pembayaran.' }
  }

  try {
    const updated = await prisma.$transaction(async tx => {
      const result = await tx.order.updateMany({
        where: {
          orderNo: safeOrderNo, memberId: session.memberId,
          paymentStatus: order.paymentStatus, fulfillmentStatus: 'pending',
          paymentProofUrl: order.paymentProofUrl,
        },
        data: { paymentProofUrl: uploadedKey, paymentStatus: 'pending_verification', updatedAt: new Date() },
      })
      if (result.count !== 1) return false
      if (order.paymentStatus !== 'pending_verification') {
        await tx.orderStatusLog.create({
          data: {
            orderNo: safeOrderNo,
            field: 'payment_status',
            oldValue: order.paymentStatus,
            newValue: 'pending_verification',
            changedBy: 'member:' + session.memberId,
            note: 'Pelanggan mengunggah bukti pembayaran',
          },
        })
      }
      return true
    })
    if (!updated) {
      await deleteStorageObject('payment-proofs', uploadedKey)
      return { error: 'Status pesanan berubah. Muat ulang halaman lalu coba kembali.' }
    }
  } catch (error) {
    await deleteStorageObject('payment-proofs', uploadedKey)
    console.error('Gagal menyimpan bukti pembayaran:', error)
    return { error: 'Gagal menyimpan bukti pembayaran.' }
  }

  const oldPath = getPaymentProofPath(order.paymentProofUrl)
  if (oldPath && oldPath !== fileName) {
    try { await deleteStorageObject('payment-proofs', oldPath) }
    catch (error) { console.error('Gagal membersihkan bukti pembayaran lama:', error) }
  }
  return { success: true }
}

export async function cancelOrder(orderNo: string, _untrustedMemberId?: string) {
  const session = await getCustomerSession()
  const safeOrderNo = String(orderNo || '').trim()
  if (!session) return { error: 'Sesi login tidak valid.' }
  if (!safeOrderNo || safeOrderNo.length > 80) return { error: 'Nomor pesanan tidak valid.' }

  try {
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT order_no FROM public.orders
        WHERE order_no = ${safeOrderNo} AND member_id = ${session.memberId}::uuid FOR UPDATE`
      const order = await tx.order.findFirst({
        where: { orderNo: safeOrderNo, memberId: session.memberId },
        select: { orderNo: true, paymentMethod: true, paymentStatus: true, fulfillmentStatus: true },
      })
      if (!order) throw new Error('Pesanan tidak ditemukan')
      const isUnpaidOrCodPending =
        order.paymentStatus === 'unpaid' ||
        (order.paymentStatus === 'cod_pending' && order.paymentMethod === 'tunai')
      if (order.fulfillmentStatus !== 'pending' || !isUnpaidOrCodPending) {
        throw new Error('Pesanan hanya dapat dibatalkan pelanggan saat masih menunggu dan belum dibayar')
      }

      const lines = await tx.orderItem.groupBy({
        by: ['productId'], where: { orderNo: safeOrderNo },
        _sum: { qty: true }, _max: { productName: true },
        orderBy: { productId: 'asc' },
      })
      if (lines.some(line => line.productId === null)) {
        throw new Error('Ada item pesanan tanpa ID produk; pembatalan dihentikan')
      }

      for (const line of lines) {
        const productId = line.productId!
        const qty = line._sum.qty ?? 0
        const locked = await tx.$queryRaw<Array<{ id: string; stock: number }>>`
          SELECT id, stock FROM public.products WHERE id = ${productId} FOR UPDATE
        `
        if (!locked.length) throw new Error(`Produk ${productId} untuk pesanan ${safeOrderNo} tidak ditemukan`)
        const before = locked[0].stock
        const updated = await tx.product.update({
          where: { id: productId },
          data: { stock: { increment: qty }, updatedAt: new Date() },
          select: { stock: true },
        })
        await tx.stockMovement.create({
          data: {
            productId, productName: line._max.productName,
            stockBefore: before, type: 'cancel', qtyChange: qty,
            balanceAfter: updated.stock, note: 'Pembatalan ' + safeOrderNo,
          },
        })
      }
      await tx.order.update({
        where: { orderNo: safeOrderNo },
        data: { fulfillmentStatus: 'cancelled', updatedAt: new Date() },
      })
      await tx.orderStatusLog.create({
        data: {
          orderNo: safeOrderNo,
          field: 'fulfillment_status',
          oldValue: order.fulfillmentStatus,
          newValue: 'cancelled',
          changedBy: 'member:' + session.memberId,
          note: 'Pembatalan pesanan oleh pelanggan',
        },
      })
    })
    return { success: true }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Pesanan tidak dapat dibatalkan.'
    console.error('Gagal membatalkan pesanan:', error)
    return { error: message }
  }
}
