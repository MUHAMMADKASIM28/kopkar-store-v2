'use server'

import { getAdminSession } from '@/lib/auth/admin-session'
import { prisma } from '@/lib/db/prisma'
import { getPublicStorageUrl } from '@/lib/storage/service'

async function getAdminIdentity() {
  const session = await getAdminSession()
  if (!session) return null
  const admin = await prisma.user.findFirst({
    where: { id: session.userId, role: 'admin' },
    select: { id: true, email: true },
  })
  return admin ? { session, admin } : null
}

export async function getAdminStoreSaleData() {
  const identity = await getAdminIdentity()
  if (!identity) return { success: false, error: 'Sesi admin tidak valid.' }
  try {
    const [products, discounts] = await Promise.all([
      prisma.product.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }),
      prisma.$queryRaw<Array<{
        id: string; name: string; type: string; value: number; scope: string;
        product_ids: string[] | null; start_date: Date | null; end_date: Date | null;
        is_active: boolean; created_at: Date;
      }>>`SELECT id, name, type, value, scope, product_ids, start_date, end_date, is_active, created_at
          FROM public.discounts WHERE is_active = true ORDER BY created_at DESC`,
    ])
    return {
      success: true,
      products: products.map(p => ({
        id: p.id, name: p.name, brand: p.brand, category: p.category,
        unit: p.unit, price: p.price, stock: p.stock, image_url: getPublicStorageUrl('products', p.imageUrl),
        description: p.description, is_active: p.isActive,
        created_at: p.createdAt.toISOString(), updated_at: p.updatedAt.toISOString(),
      })),
      discounts: discounts.map(d => ({
        ...d,
        type: d.type as 'percent' | 'fixed',
        start_date: d.start_date instanceof Date ? d.start_date.toISOString().slice(0, 10) : d.start_date,
        end_date: d.end_date instanceof Date ? d.end_date.toISOString().slice(0, 10) : d.end_date,
        created_at: d.created_at.toISOString(),
      })),
    }
  } catch (error) {
    console.error('Gagal memuat data penjualan toko:', error)
    return { success: false, error: 'Gagal memuat produk dan promo.' }
  }
}

export async function recordAdminStoreSale(input: {
  orderNo: string
  paymentMethod: string
  notes: string
  customerName: string
  memberNo: string
  sap: string
  nik: string
  discountNote: string
  items: Array<{ product_id: string; qty: number; price: number }>
  transactionDate: string
}) {
  const identity = await getAdminIdentity()
  if (!identity) return { success: false, error: 'Sesi admin tidak valid.' }

  const orderNo = String(input.orderNo || '').trim()
  const paymentMethod = String(input.paymentMethod || '')
  const allowedPayments = ['tunai', 'qris', 'kopocket', 'kredit']
  const date = String(input.transactionDate || '')
  const items = Array.isArray(input.items) ? input.items : []
  if (!/^ORD-OFF-[A-Za-z0-9-]{6,50}$/.test(orderNo) ||
      !allowedPayments.includes(paymentMethod) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      items.length < 1 || items.length > 100 ||
      items.some(item => !item || typeof item.product_id !== 'string' ||
        !item.product_id.trim() || item.product_id.length > 255 ||
        !Number.isSafeInteger(Number(item.qty)) || Number(item.qty) < 1 || Number(item.qty) > 100000)) {
    return { success: false, error: 'Data transaksi toko tidak valid.' }
  }

  // Merge duplicate product lines and sort IDs so concurrent sales acquire row locks
  // in a stable order. This reduces deadlock risk when two admins sell overlapping items.
  const quantities = new Map<string, number>()
  for (const item of items) {
    const productId = item.product_id.trim()
    const qty = Number(item.qty)
    const nextQty = (quantities.get(productId) || 0) + qty
    if (!Number.isSafeInteger(nextQty) || nextQty > 100000) {
      return { success: false, error: 'Jumlah gabungan setiap produk maksimal 100.000 unit per transaksi.' }
    }
    quantities.set(productId, nextQty)
  }
  const normalizedItems = [...quantities.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([product_id, qty]) => ({ product_id, qty }))

  const notes = String(input.notes || '').slice(0, 1000)
  const customerName = String(input.customerName || '').trim().slice(0, 150)
  const memberNo = String(input.memberNo || '').trim().slice(0, 80)
  const sap = String(input.sap || '').trim().slice(0, 80)
  const nik = String(input.nik || '').trim().slice(0, 80)
  if (paymentMethod === 'kredit' && (!customerName || !memberNo)) {
    return { success: false, error: 'Nama dan nomor anggota wajib diisi untuk transaksi kredit.' }
  }

  try {
    await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('app.actor', ${'admin:' + identity.admin.id}, true)`
      const existing = await tx.order.findUnique({ where: { orderNo }, select: { orderNo: true } })
      if (existing) throw new Error('Nomor transaksi sudah digunakan.')
      const isCredit = paymentMethod === 'kredit'
      const transactionDate = new Date(`${date}T00:00:00.000Z`)
      await tx.order.create({
        data: {
          orderNo, transactionDate, userEmail: 'toko@offline.local',
          userName: isCredit ? (customerName || 'Karyawan Kredit') : 'Pelanggan Toko',
          fulfillmentType: 'store', paymentMethod,
          paymentStatus: isCredit ? 'unpaid' : 'paid',
          fulfillmentStatus: 'completed', subtotal: 0, discountAmount: 0,
          discountId: null, total: 0, address: 'Toko', notes: notes || null,
          memberNo: isCredit ? (memberNo || '-') : '-',
          sap: isCredit ? (sap || '-') : '-', nik: isCredit ? (nik || '-') : '-',
        },
      })

      let subtotal = 0
      let discountTotal = 0
      const appliedDiscountIds = new Set<string>()
      for (const item of normalizedItems) {
        const productId = item.product_id
        const qty = item.qty
        const locked = await tx.$queryRaw<Array<{
          id: string; name: string; unit: string | null; price: number; stock: number; is_active: boolean;
        }>>`
          SELECT id, name, unit, price, stock, is_active
          FROM public.products WHERE id = ${productId} FOR UPDATE
        `
        const product = locked[0]
        if (!product || !product.is_active) throw new Error(`Produk ${productId} tidak ditemukan atau tidak aktif.`)
        if (!Number.isInteger(product.price) || product.price < 0) throw new Error(`Harga produk ${product.name} tidak valid.`)
        if (product.stock < qty) throw new Error(`Stok ${product.name} tidak mencukupi (sisa ${product.stock}).`)

        const discounts = await tx.$queryRaw<Array<{ id: string; name: string; type: string; value: number }>>`
          SELECT d.id, d.name, d.type, d.value
          FROM public.discounts d
          WHERE d.is_active = true
            AND (d.start_date IS NULL OR d.start_date <= ${date}::date)
            AND (d.end_date IS NULL OR d.end_date >= ${date}::date)
            AND (d.scope = 'all' OR (
              d.scope = 'selected_products'
              AND coalesce(d.product_ids, ARRAY[]::text[]) @> ARRAY[${product.id}]::text[]
            ))
          ORDER BY d.created_at DESC, d.id DESC LIMIT 1
        `
        let discount: (typeof discounts)[number] | null = discounts[0] ?? null
        let discountedUnit = product.price
        if (discount) {
          if (discount.type === 'percent') {
            discountedUnit = Math.max(0, Math.round(product.price * (100 - discount.value) / 100))
          } else if (discount.type === 'fixed') {
            discountedUnit = Math.max(0, product.price - discount.value)
          } else {
            throw new Error(`Tipe diskon untuk produk ${product.name} tidak valid.`)
          }
          if (discountedUnit >= product.price) discount = null
          if (!discount) discountedUnit = product.price
        }

        const lineSubtotal = product.price * qty
        const lineDiscount = (product.price - discountedUnit) * qty
        subtotal += lineSubtotal
        discountTotal += lineDiscount
        if (subtotal > 2147483647 || discountTotal > 2147483647) {
          throw new Error('Nilai transaksi melebihi batas yang diizinkan.')
        }

        await tx.orderItem.create({
          data: {
            orderNo, productId: product.id, productName: product.name,
            unit: product.unit, price: product.price, qty,
            subtotal: lineSubtotal, discountId: discount?.id ?? null,
            discountName: discount?.name ?? null, discountAmount: lineDiscount,
          },
        })
        if (discount?.id) appliedDiscountIds.add(discount.id)

        const updated = await tx.product.update({
          where: { id: product.id },
          data: { stock: { decrement: qty }, updatedAt: new Date() },
          select: { stock: true },
        })
        await tx.stockMovement.create({
          data: {
            productId: product.id, productName: product.name,
            stockBefore: product.stock, type: 'sale', qtyChange: -qty,
            balanceAfter: updated.stock,
            note: 'Penjualan Toko ' + orderNo,
            userEmail: (identity.admin.email || 'admin').slice(0, 254),
          },
        })
      }

      const discountId = appliedDiscountIds.size === 1 ? [...appliedDiscountIds][0] : null
      await tx.order.update({
        where: { orderNo },
        data: {
          subtotal, discountAmount: discountTotal, discountId,
          total: subtotal - discountTotal, updatedAt: new Date(),
        },
      })
    })
    return { success: true }
  } catch (error) {
    console.error('Transaksi toko gagal:', error)
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Transaksi toko gagal disimpan.',
    }
  }
}
