'use server'

import { randomUUID } from 'node:crypto'
import { getAdminSession } from '@/lib/auth/admin-session'
import { prisma } from '@/lib/db/prisma'

async function isActiveAdmin() {
  const session = await getAdminSession()
  if (!session) return false
  const admin = await prisma.user.findFirst({
    where: { id: session.userId, role: 'admin' }, select: { id: true },
  })
  return Boolean(admin)
}

export async function getAdminDiscountData() {
  if (!(await isActiveAdmin())) return { success: false, error: 'Sesi admin tidak valid.' }
  try {
    const [products, discounts] = await Promise.all([
      prisma.product.findMany({
        select: { id: true, name: true, price: true, isActive: true },
        orderBy: { name: 'asc' },
      }),
      prisma.$queryRaw<Array<{
        id: string; name: string; type: string; value: number; scope: string;
        product_ids: string[] | null; start_date: Date | null; end_date: Date | null;
        is_active: boolean; created_at: Date;
      }>>`SELECT id, name, type, value, scope, product_ids, start_date, end_date, is_active, created_at
          FROM public.discounts ORDER BY created_at DESC`,
    ])
    return {
      success: true,
      products: products.map(p => ({ id: p.id, name: p.name, price: p.price, is_active: p.isActive })),
      discounts: discounts.map(d => ({
        ...d,
        start_date: d.start_date instanceof Date ? d.start_date.toISOString().slice(0, 10) : d.start_date,
        end_date: d.end_date instanceof Date ? d.end_date.toISOString().slice(0, 10) : d.end_date,
        created_at: d.created_at.toISOString(),
      })),
    }
  } catch (error) {
    console.error('Gagal memuat data diskon:', error)
    return { success: false, error: 'Gagal memuat data diskon dan produk.' }
  }
}

export async function saveAdminDiscount(input: {
  id: string | null
  name: string
  type: 'percent' | 'fixed'
  value: number
  scope: 'all' | 'selected_products'
  product_ids: string[] | null
  start_date: string | null
  end_date: string | null
  is_active: boolean
}) {
  if (!(await isActiveAdmin())) return { success: false, error: 'Sesi admin tidak valid.' }

  if (!input || typeof input !== 'object') {
    return { success: false, error: 'Data diskon tidak valid.' }
  }
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  const type = input.type
  const value = Number(input.value)
  const scope = input.scope
  const ids = Array.isArray(input.product_ids)
    ? [...new Set(input.product_ids.map(id => String(id).trim()).filter(Boolean))]
    : null
  const startDate = input.start_date ? String(input.start_date) : null
  const endDate = input.end_date ? String(input.end_date) : null
  const id = input.id ? String(input.id).trim() : `DISC-${randomUUID()}`

  if (!name || name.length > 120 || !['percent', 'fixed'].includes(type) ||
      !['all', 'selected_products'].includes(scope) ||
      (ids && (ids.length > 100 || ids.some(productId => productId.length > 255))) ||
      !Number.isSafeInteger(value) || value <= 0 ||
      (type === 'percent' && value > 100) ||
      (scope === 'selected_products' && (!ids || ids.length === 0)) ||
      (startDate && !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) ||
      (endDate && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) ||
      (startDate && endDate && startDate > endDate) ||
      !/^DISC-[A-Za-z0-9-]{1,80}$/.test(id)) {
    return { success: false, error: 'Data diskon tidak valid.' }
  }

  try {
    await prisma.$transaction(async tx => {
      if (scope === 'selected_products') {
        const matched = await tx.product.findMany({
          where: { id: { in: ids || [] } }, select: { id: true },
        })
        if (matched.length !== ids?.length) throw new Error('Satu atau beberapa produk diskon tidak ditemukan.')
      }

      const productIdsJson = JSON.stringify(ids || [])
      if (input.id) {
        const updated = await tx.$executeRaw`
          UPDATE public.discounts
          SET name = ${name}, type = ${type}, value = ${value}, scope = ${scope},
              product_ids = CASE WHEN ${scope} = 'all' THEN NULL
                ELSE ARRAY(SELECT jsonb_array_elements_text(${productIdsJson}::jsonb)) END,
              start_date = ${startDate}::date, end_date = ${endDate}::date,
              is_active = ${Boolean(input.is_active)}
          WHERE id = ${id}
        `
        if (updated === 0) throw new Error('Diskon tidak ditemukan.')
      } else {
        await tx.$executeRaw`
          INSERT INTO public.discounts
            (id, name, type, value, scope, product_ids, start_date, end_date, is_active)
          VALUES (
            ${id}, ${name}, ${type}, ${value}, ${scope},
            CASE WHEN ${scope} = 'all' THEN NULL
              ELSE ARRAY(SELECT jsonb_array_elements_text(${productIdsJson}::jsonb)) END,
            ${startDate}::date, ${endDate}::date, ${Boolean(input.is_active)}
          )
        `
      }
    })
    return { success: true }
  } catch (error) {
    console.error('Gagal menyimpan diskon:', error)
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Gagal menyimpan diskon.',
    }
  }
}

export async function deleteAdminDiscount(id: string) {
  if (!(await isActiveAdmin())) return { success: false, error: 'Sesi admin tidak valid.' }
  const safeId = String(id || '').trim()
  if (!safeId || safeId.length > 100) return { success: false, error: 'ID diskon tidak valid.' }

  try {
    const deactivated = await prisma.$transaction(async tx => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM public.discounts WHERE id = ${safeId} FOR UPDATE
      `
      if (!rows.length) throw new Error('Diskon tidak ditemukan.')
      const [itemCount, orderCount] = await Promise.all([
        tx.orderItem.count({ where: { discountId: safeId } }),
        tx.order.count({ where: { discountId: safeId } }),
      ])
      const hasHistory = itemCount > 0 || orderCount > 0
      if (hasHistory) {
        await tx.$executeRaw`UPDATE public.discounts SET is_active = false WHERE id = ${safeId}`
      } else {
        await tx.$executeRaw`DELETE FROM public.discounts WHERE id = ${safeId}`
      }
      return hasHistory
    })
    return { success: true, deactivated }
  } catch (error) {
    console.error('Gagal menghapus diskon:', error)
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Gagal menghapus atau menonaktifkan diskon.',
    }
  }
}
