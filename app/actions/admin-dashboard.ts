'use server'

import { prisma } from '@/lib/db/prisma'
import { getAdminSession } from '@/lib/auth/admin-session'

export async function getAdminDashboardOrders() {
  const session = await getAdminSession()
  if (!session) return { success: false, error: 'Sesi admin tidak valid.' }

  const admin = await prisma.user.findFirst({
    where: { id: session.userId, role: 'admin' },
    select: { id: true },
  })
  if (!admin) return { success: false, error: 'Akses Admin ditolak.' }

  try {
    const [recent, orders] = await Promise.all([
      prisma.order.findMany({
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
      prisma.order.findMany({
        select: {
          total: true,
          fulfillmentStatus: true,
          paymentStatus: true,
          createdAt: true,
        },
      }),
    ])

    // Keep the existing snake_case response contract consumed by the dashboard UI.
    const recentOrders = recent.map((order) => ({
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
    }))

    return {
      success: true,
      recentOrders,
      allOrders: orders.map((order) => ({
        total: order.total,
        fulfillment_status: order.fulfillmentStatus,
        payment_status: order.paymentStatus,
        created_at: order.createdAt.toISOString(),
      })),
    }
  } catch (error) {
    console.error('Gagal memuat dashboard admin:', error)
    return { success: false, error: 'Gagal memuat ringkasan dashboard.' }
  }
}
