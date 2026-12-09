'use server'

import { prisma } from '@/lib/db/prisma'
import { getCustomerSession } from '@/lib/auth/customer-session'

type CheckoutForm = { type: string; payment: string; address: string; notes?: string }
type CheckoutItem = { id: string; qty: number }

type DiscountRow = { id: string; name: string; type: string; value: number }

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
    if (!id || id.length > 255 || !Number.isSafeInteger(qty) || qty < 1 || qty > 1000) {
      return { error: 'Jumlah atau produk pada keranjang tidak valid.' }
    }
    normalizedItems.push({ id, qty })
  }

  if (!formData || typeof formData !== 'object' ||
      !['delivery', 'pickup'].includes(formData.type)) {
    return { error: 'Metode pengiriman tidak valid.' }
  }
  const address = typeof formData.address === 'string' ? formData.address.trim() : ''
  if (address.length > 2000) return { error: 'Alamat pengiriman maksimal 2.000 karakter.' }
  if (formData.type === 'delivery' && !address) return { error: 'Alamat pengiriman wajib diisi.' }

  const paymentAliases: Record<string, string> = {
    cash: 'tunai', tunai: 'tunai', credit: 'kredit', kredit: 'kredit',
    qris: 'qris', kopocket: 'kopocket',
  }
  const paymentMethod = paymentAliases[String(formData.payment || '').toLowerCase()]
  if (!paymentMethod) return { error: 'Metode pembayaran tidak valid.' }
  const notes = typeof formData.notes === 'string' ? formData.notes.trim().slice(0, 1000) : ''

  try {
    const orderNo = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('app.actor', ${'member:' + session.memberId}, true)`
      // Aggregate duplicate product lines and lock products in deterministic order.
      const quantities = new Map<string, number>()
      for (const item of normalizedItems) {
        quantities.set(item.id, (quantities.get(item.id) || 0) + item.qty)
      }
      if ([...quantities.values()].some(qty => qty > 1000)) {
        throw new Error('Jumlah setiap produk maksimal 1.000 unit per pesanan.')
      }
      const lines = [...quantities.entries()].sort(([a], [b]) => a.localeCompare(b))

      const calculated: Array<{
        productId: string; productName: string; unit: string | null;
        price: number; qty: number; subtotal: number;
        discountId: string | null; discountName: string | null; discountAmount: number;
      }> = []
      let subtotal = 0
      let discountTotal = 0

      for (const [productId, qty] of lines) {
        const locked = await tx.$queryRaw<Array<{
          id: string; name: string; unit: string | null; price: number; stock: number; is_active: boolean;
        }>>`
          SELECT id, name, unit, price, stock, is_active
          FROM public.products WHERE id = ${productId} FOR UPDATE
        `
        const product = locked[0]
        if (!product || !product.is_active) throw new Error(`Produk ${productId} tidak ditemukan atau tidak aktif`)
        if (!Number.isInteger(product.price) || product.price < 0) throw new Error(`Harga produk ${product.name} tidak valid`)
        if (product.stock < qty) throw new Error(`Stok ${product.name} tidak cukup`)

        const discounts = await tx.$queryRaw<DiscountRow[]>`
          SELECT d.id, d.name, d.type, d.value
          FROM public.discounts d
          WHERE d.is_active = true
            AND (d.start_date IS NULL OR d.start_date <= (now() AT TIME ZONE 'Asia/Makassar')::date)
            AND (d.end_date IS NULL OR d.end_date >= (now() AT TIME ZONE 'Asia/Makassar')::date)
            AND (
              d.scope = 'all'
              OR (d.scope = 'selected_products'
                  AND coalesce(d.product_ids, ARRAY[]::text[]) @> ARRAY[${product.id}]::text[])
            )
          ORDER BY d.created_at DESC, d.id DESC
          LIMIT 1
        `
        let discount: DiscountRow | null = discounts[0] ?? null
        let discountedUnit = product.price
        if (discount) {
          if (discount.type === 'percent') {
            discountedUnit = Math.max(0, Math.round(product.price * (100 - discount.value) / 100))
          } else if (discount.type === 'fixed') {
            discountedUnit = Math.max(0, product.price - discount.value)
          } else {
            throw new Error(`Tipe diskon untuk produk ${product.name} tidak valid`)
          }
          if (discountedUnit >= product.price) discount = null
          if (!discount) discountedUnit = product.price
        }

        const lineSubtotal = product.price * qty
        const lineDiscount = (product.price - discountedUnit) * qty
        subtotal += lineSubtotal
        discountTotal += lineDiscount
        if (subtotal > 2147483647 || discountTotal > 2147483647) {
          throw new Error('Nilai pesanan melebihi batas yang diizinkan')
        }
        calculated.push({
          productId: product.id, productName: product.name, unit: product.unit,
          price: product.price, qty, subtotal: lineSubtotal,
          discountId: discount?.id ?? null, discountName: discount?.name ?? null,
          discountAmount: lineDiscount,
        })
      }

      const total = subtotal - discountTotal
      if (total < 0 || total > 2147483647) throw new Error('Total pesanan tidak valid')
      const distinctDiscounts = [...new Set(calculated.map(x => x.discountId).filter(Boolean))]
      const orderDiscountId = distinctDiscounts.length === 1 ? distinctDiscounts[0] : null

      const prefixRows = await tx.$queryRaw<Array<{ prefix: string }>>`
        SELECT 'ORD-ON-' || to_char(clock_timestamp() AT TIME ZONE 'Asia/Makassar', 'YYMMDD') || '-' AS prefix
      `
      const prefix = prefixRows[0].prefix
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${prefix})::bigint)::text`
      let generatedOrderNo = ''
      for (let attempt = 0; attempt < 20; attempt++) {
        const suffix = Math.floor(Math.random() * 1_000_000).toString().padStart(6, '0')
        generatedOrderNo = prefix + suffix
        const exists = await tx.order.findUnique({ where: { orderNo: generatedOrderNo }, select: { orderNo: true } })
        if (!exists) break
        generatedOrderNo = ''
      }
      if (!generatedOrderNo) throw new Error('Gagal membuat nomor pesanan. Silakan coba kembali.')

      await tx.order.create({
        data: {
          orderNo: generatedOrderNo, memberId: session.memberId,
          fulfillmentType: formData.type, paymentMethod,
          paymentStatus: 'unpaid', fulfillmentStatus: 'pending',
          subtotal, discountId: orderDiscountId, discountAmount: discountTotal,
          total, address: formData.type === 'delivery' ? address : '',
          notes: notes || null,
        },
      })

      for (const line of calculated) {
        const beforeRows = await tx.$queryRaw<Array<{ stock: number }>>`
          SELECT stock FROM public.products WHERE id = ${line.productId} FOR UPDATE
        `
        const before = beforeRows[0]?.stock
        if (before === undefined || before < line.qty) throw new Error('Stok produk berubah. Silakan ulangi checkout.')
        await tx.orderItem.create({
          data: {
            orderNo: generatedOrderNo, productId: line.productId,
            productName: line.productName, unit: line.unit, price: line.price,
            qty: line.qty, subtotal: line.subtotal, discountId: line.discountId,
            discountName: line.discountName, discountAmount: line.discountAmount,
          },
        })
        const updated = await tx.product.update({
          where: { id: line.productId },
          data: { stock: { decrement: line.qty }, updatedAt: new Date() },
          select: { stock: true },
        })
        await tx.stockMovement.create({
          data: {
            productId: line.productId, productName: line.productName,
            stockBefore: before, type: 'sale', qtyChange: -line.qty,
            balanceAfter: updated.stock, note: 'Order ' + generatedOrderNo,
          },
        })
      }
      return generatedOrderNo
    })
    return { success: true, orderNo }
  } catch (error) {
    console.error('Checkout Error:', error)
    return { error: error instanceof Error ? error.message : 'Gagal membuat pesanan.' }
  }
}
