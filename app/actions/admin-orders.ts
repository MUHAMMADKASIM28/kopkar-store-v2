'use server'

import { prisma } from '@/lib/db/prisma'
import { getAdminSession } from '@/lib/auth/admin-session'
import { attachPaymentProofSignedUrl } from '@/lib/storage/payment-proof'

async function requireActiveAdmin() {
  const session = await getAdminSession()
  if (!session) return false
  const admin = await prisma.user.findFirst({
    where: { id: session.userId, role: 'admin' }, select: { id: true },
  })
  return Boolean(admin)
}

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
  }
}

export async function assertAdminSession() {
  return await requireActiveAdmin()
    ? { success: true }
    : { success: false, error: 'Sesi admin tidak valid. Silakan login kembali.' }
}

export async function getAdminPendingReviewCount() {
  if (!(await requireActiveAdmin())) {
    return { success: false, count: 0, error: 'Sesi admin tidak valid.' }
  }
  try {
    const count = await prisma.order.count({
      where: {
        fulfillmentStatus: { not: 'cancelled' },
        OR: [
          { fulfillmentStatus: 'pending' },
          { paymentStatus: 'pending_verification' },
        ],
      },
    })
    return { success: true, count }
  } catch (error) {
    console.error('Gagal menghitung pesanan yang perlu ditinjau:', error)
    return { success: false, count: 0, error: 'Gagal menghitung pesanan.' }
  }
}

export async function getAdminOrders() {
  if (!(await requireActiveAdmin())) {
    return { success: false, error: 'Sesi admin tidak valid. Silakan login kembali.' }
  }
  try {
    const orders = await prisma.order.findMany({ orderBy: { createdAt: 'desc' } })
    return {
      success: true,
      data: await Promise.all(orders.map(order => attachPaymentProofSignedUrl(toOrderRecord(order)))),
    }
  } catch (error) {
    console.error('Gagal memuat pesanan admin:', error)
    return { success: false, error: 'Gagal memuat pesanan.' }
  }
}

export async function getAdminOrderItems(orderNo: string) {
  if (!(await requireActiveAdmin())) {
    return { success: false, error: 'Sesi admin tidak valid. Silakan login kembali.' }
  }
  const safeOrderNo = String(orderNo || '').trim()
  if (!safeOrderNo || safeOrderNo.length > 80) {
    return { success: false, error: 'Nomor pesanan tidak valid.' }
  }
  try {
    const items = await prisma.orderItem.findMany({ where: { orderNo: safeOrderNo } })
    return {
      success: true,
      data: items.map(item => ({
        id: item.id, order_no: item.orderNo, product_id: item.productId,
        product_name: item.productName, unit: item.unit, price: item.price,
        qty: item.qty, subtotal: item.subtotal, discount_id: item.discountId,
        discount_name: item.discountName, discount_amount: item.discountAmount,
      })),
    }
  } catch (error) {
    console.error('Gagal memuat detail item pesanan:', error)
    return { success: false, error: 'Gagal memuat detail item pesanan.' }
  }
}

export async function updateAdminOrderStatus(
  orderNo: string,
  fulfillmentStatus: string | null,
  paymentStatus: string | null
) {
  if (!(await requireActiveAdmin())) {
    return { success: false, error: 'Sesi admin tidak valid. Silakan login kembali.' }
  }

  const safeOrderNo = String(orderNo || '').trim()
  const allowedFulfillment = ['pending', 'processing', 'shipped', 'completed', 'cancelled']
  const allowedPayment = ['unpaid', 'pending_verification', 'paid', 'rejected']
  if (!safeOrderNo || safeOrderNo.length > 80 ||
      (fulfillmentStatus !== null && !allowedFulfillment.includes(fulfillmentStatus)) ||
      (paymentStatus !== null && !allowedPayment.includes(paymentStatus)) ||
      (fulfillmentStatus === null && paymentStatus === null)) {
    return { success: false, error: 'Data perubahan status tidak valid.' }
  }

  const adminSession = await getAdminSession()
  if (!adminSession) return { success: false, error: 'Sesi admin tidak valid. Silakan login kembali.' }

  try {
    const data = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT order_no FROM public.orders WHERE order_no = ${safeOrderNo} FOR UPDATE`
      const order = await tx.order.findUnique({ where: { orderNo: safeOrderNo } })
      if (!order) throw new Error('Pesanan tidak ditemukan.')

      const nextPayment = paymentStatus ?? order.paymentStatus
      const nextFulfillment = fulfillmentStatus ?? order.fulfillmentStatus

      if (paymentStatus !== null) {
        if (order.fulfillmentStatus === 'cancelled') {
          throw new Error('Status pembayaran pesanan yang dibatalkan tidak dapat diubah')
        }
        if (!['paid', 'rejected'].includes(paymentStatus)) {
          throw new Error('Perubahan status pembayaran tidak diizinkan')
        }
        if (paymentStatus === 'paid' && order.paymentStatus !== 'paid') {
          if (['qris', 'kopocket'].includes(order.paymentMethod)) {
            if (order.paymentStatus !== 'pending_verification' || !order.paymentProofUrl) {
              throw new Error('QRIS/Kopocket hanya dapat dilunasi setelah bukti pembayaran diverifikasi')
            }
          } else if (!['unpaid', 'cod_pending', 'rejected'].includes(order.paymentStatus)) {
            throw new Error('Status pembayaran tidak dapat diubah menjadi lunas')
          }
        } else if (paymentStatus === 'rejected') {
          if (!['qris', 'kopocket'].includes(order.paymentMethod) || order.paymentStatus !== 'pending_verification') {
            throw new Error('Hanya bukti QRIS/Kopocket yang menunggu verifikasi dapat ditolak')
          }
        }
      }

      if (fulfillmentStatus !== null) {
        if (!['processing', 'shipped', 'completed', 'cancelled'].includes(fulfillmentStatus)) {
          throw new Error('Status pesanan tidak valid')
        }
        if (fulfillmentStatus === 'processing') {
          if (order.fulfillmentStatus !== 'pending') throw new Error('Pesanan tidak berada pada status menunggu')
          if (['qris', 'kopocket'].includes(order.paymentMethod) && order.paymentStatus !== 'paid') {
            throw new Error('QRIS/Kopocket harus diverifikasi lunas terlebih dahulu sebelum diproses')
          }
        } else if (fulfillmentStatus === 'shipped') {
          if (order.fulfillmentStatus !== 'processing') throw new Error('Pesanan harus diproses sebelum dikirim')
          if (['qris', 'kopocket'].includes(order.paymentMethod) && order.paymentStatus !== 'paid') {
            throw new Error('QRIS/Kopocket harus diverifikasi lunas terlebih dahulu sebelum dikirim')
          }
        } else if (fulfillmentStatus === 'completed') {
          if (order.fulfillmentStatus !== 'shipped') throw new Error('Pesanan harus dikirim atau siap diambil sebelum diselesaikan')
          if (['qris', 'kopocket'].includes(order.paymentMethod) && order.paymentStatus !== 'paid') {
            throw new Error('QRIS/Kopocket harus diverifikasi lunas sebelum pesanan diselesaikan')
          }
        } else if (fulfillmentStatus === 'cancelled') {
          if (!['pending', 'processing'].includes(order.fulfillmentStatus)) {
            throw new Error('Pesanan yang sudah dikirim atau selesai tidak dapat dibatalkan')
          }
          if (nextPayment === 'paid') {
            throw new Error('Pesanan lunas memerlukan proses pengembalian dana sebelum dibatalkan')
          }

          const lines = await tx.orderItem.groupBy({
            by: ['productId'],
            where: { orderNo: safeOrderNo },
            _sum: { qty: true },
            _max: { productName: true },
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
              where: { id: productId }, data: { stock: { increment: qty }, updatedAt: new Date() },
              select: { stock: true },
            })
            await tx.stockMovement.create({
              data: {
                productId, productName: line._max.productName,
                stockBefore: before, type: 'cancel', qtyChange: qty,
                balanceAfter: updated.stock, note: 'Pembatalan admin ' + safeOrderNo,
              },
            })
          }
        }
      }

      const finalPayment = fulfillmentStatus === 'completed' && order.paymentMethod !== 'kredit'
        ? 'paid'
        : nextPayment
      await tx.order.update({
        where: { orderNo: safeOrderNo },
        data: {
          paymentStatus: finalPayment,
          fulfillmentStatus: nextFulfillment,
          updatedAt: new Date(),
        },
      })

      const changedBy = 'admin:' + adminSession.userId
      if (order.paymentStatus !== finalPayment) {
        await tx.orderStatusLog.create({
          data: {
            orderNo: safeOrderNo,
            field: 'payment_status',
            oldValue: order.paymentStatus,
            newValue: finalPayment,
            changedBy,
            note: 'Perubahan status pembayaran oleh admin',
          },
        })
      }
      if (order.fulfillmentStatus !== nextFulfillment) {
        await tx.orderStatusLog.create({
          data: {
            orderNo: safeOrderNo,
            field: 'fulfillment_status',
            oldValue: order.fulfillmentStatus,
            newValue: nextFulfillment,
            changedBy,
            note: 'Perubahan status pesanan oleh admin',
          },
        })
      }
      return { success: true, payment_status: finalPayment, fulfillment_status: nextFulfillment }
    })
    return { success: true, data }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal memperbarui status.'
    console.error('Gagal memperbarui status pesanan:', error)
    return { success: false, error: message }
  }
}
