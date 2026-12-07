'use server'

import 'server-only'
import { prisma } from '@/lib/db/prisma'
import { getPublicStorageUrl } from '@/lib/storage/service'

type DiscountRow = {
  id: string; name: string; type: string; value: number; scope: string;
  product_ids: string[] | null; start_date: Date | null; end_date: Date | null;
  is_active: boolean; created_at: Date;
}

function mapDiscount(d: DiscountRow) {
  return {
    id: d.id, name: d.name, type: d.type as 'percent' | 'fixed', value: d.value, scope: d.scope,
    product_ids: d.product_ids,
    start_date: d.start_date instanceof Date ? d.start_date.toISOString().slice(0, 10) : null,
    end_date: d.end_date instanceof Date ? d.end_date.toISOString().slice(0, 10) : null,
    is_active: d.is_active, created_at: d.created_at.toISOString(),
  }
}

function mapProduct(p: {
  id: string; name: string; brand: string | null; category: string | null;
  unit: string | null; price: number; stock: number; imageUrl: string | null;
  description?: string | null; isActive: boolean; createdAt?: Date; updatedAt?: Date;
}) {
  return {
    id: p.id, name: p.name, brand: p.brand, category: p.category,
    unit: p.unit, price: p.price, stock: p.stock, image_url: getPublicStorageUrl('products', p.imageUrl),
    ...(p.description !== undefined ? { description: p.description } : {}),
    is_active: p.isActive,
    ...(p.createdAt ? { created_at: p.createdAt.toISOString() } : {}),
    ...(p.updatedAt ? { updated_at: p.updatedAt.toISOString() } : {}),
  }
}

async function getActiveDiscountRows() {
  return prisma.$queryRaw<DiscountRow[]>`
    SELECT id, name, type, value, scope, product_ids, start_date, end_date, is_active, created_at
    FROM public.discounts
    WHERE is_active = true
    ORDER BY created_at DESC, id DESC
  `
}

export async function getPublicCatalogData() {
  const [products, discounts] = await Promise.all([
    prisma.product.findMany({
      where: { isActive: true },
      select: {
        id: true, name: true, brand: true, category: true, unit: true,
        price: true, stock: true, imageUrl: true, isActive: true,
      },
      orderBy: { name: 'asc' },
    }),
    getActiveDiscountRows(),
  ])
  return { products: products.map(mapProduct), discounts: discounts.map(mapDiscount) }
}

export async function getPublicCartProducts() {
  const [products, discounts] = await Promise.all([
    prisma.product.findMany({
      select: {
        id: true, name: true, brand: true, category: true, unit: true,
        price: true, stock: true, imageUrl: true, description: true,
        isActive: true, createdAt: true, updatedAt: true,
      },
      orderBy: { name: 'asc' },
    }),
    getActiveDiscountRows(),
  ])
  return { products: products.map(mapProduct), discounts: discounts.map(mapDiscount) }
}

export async function getPublicProductData(productId: string) {
  const safeId = String(productId || '').trim()
  if (!safeId || safeId.length > 255) return { product: null, discounts: [] }
  const [product, discounts] = await Promise.all([
    prisma.product.findFirst({
      where: { id: safeId, isActive: true },
      select: {
        id: true, name: true, brand: true, category: true, unit: true,
        price: true, stock: true, imageUrl: true, description: true,
        isActive: true, createdAt: true, updatedAt: true,
      },
    }),
    getActiveDiscountRows(),
  ])
  return {
    product: product ? mapProduct(product) : null,
    discounts: discounts.map(mapDiscount),
  }
}

export async function getPublicBanners() {
  const banners = await prisma.banner.findMany({
    where: { isActive: true },
    orderBy: { createdAt: 'desc' },
  })
  return banners.map(banner => ({
    id: banner.id, title: banner.title, link: banner.link,
    image_url: getPublicStorageUrl('banners', banner.imageUrl), is_active: banner.isActive,
    created_at: banner.createdAt.toISOString(),
  }))
}
