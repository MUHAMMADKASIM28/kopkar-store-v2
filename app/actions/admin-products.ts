'use server'

import 'server-only'
import { randomUUID } from 'node:crypto'
import { getAdminSession } from '@/lib/auth/admin-session'
import { createAdminClient } from '@/lib/supabase/admin'
import { prisma } from '@/lib/db/prisma'
import {
  deleteProduct,
  exportProducts,
  getProductStats,
  listProducts,
  saveProduct,
} from '@/lib/repositories/product-repository'

async function getAdmin() {
  const session = await getAdminSession()
  if (!session) throw new Error('Sesi admin tidak valid.')

  const admin = await prisma.user.findFirst({
    where: { id: session.userId, role: 'admin' },
    select: { id: true, email: true, role: true },
  })

  if (!admin) throw new Error('Akses admin ditolak.')
  return admin
}

function storagePathFromUrl(value: unknown, bucket: string): string | null {
  if (typeof value !== 'string') return null
  const marker = `/storage/v1/object/public/${bucket}/`
  const index = value.indexOf(marker)
  if (index < 0) return null
  try { return decodeURIComponent(value.slice(index + marker.length).split('?')[0]) }
  catch { return null }
}

export async function getAdminProducts(input: { page?: number; limit?: number; search?: string; status?: string }) {
  try {
    await getAdmin()
    const page = Math.max(1, Math.min(10000, Math.floor(Number(input.page) || 1)))
    const limit = Math.max(1, Math.min(100, Math.floor(Number(input.limit) || 20)))
    const status = ['Aktif', 'Nonaktif'].includes(String(input.status))
      ? (input.status as 'Aktif' | 'Nonaktif')
      : 'Semua'
    const [result, stats] = await Promise.all([
      listProducts({
        page,
        limit,
        search: String(input.search || '').trim().slice(0, 100),
        status,
      }),
      getProductStats(),
    ])
    return { success: true, products: result.products, total: result.total, stats }
  } catch (error) {
    console.error('getAdminProducts:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Gagal memuat produk.' }
  }
}

export async function exportAdminProducts() {
  try {
    await getAdmin()
    const products = await exportProducts()
    return { success: true, products }
  } catch (error) {
    console.error('exportAdminProducts:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Gagal ekspor produk.' }
  }
}

export async function saveAdminProduct(form: FormData) {
  let uploadedPath: string | null = null
  try {
    const admin = await getAdmin()
    const id = String(form.get('id') || '').trim()
    const name = String(form.get('name') || '').trim()
    const brand = String(form.get('brand') || '').trim()
    const category = String(form.get('category') || '').trim()
    const unit = String(form.get('unit') || '').trim()
    const price = Number(form.get('price'))
    const stock = Number(form.get('stock'))
    const description = String(form.get('description') || '').slice(0, 5000)
    const isActive = String(form.get('is_active')) === 'true'
    const oldImageUrl = String(form.get('old_image_url') || '')
    const file = form.get('image')

    if (!name || name.length > 180 || !brand || brand.length > 120 || !category || category.length > 80 || !unit || unit.length > 80 ||
        !Number.isSafeInteger(price) || price < 0 || price > 1000000000 ||
        !Number.isSafeInteger(stock) || stock < 0 || stock > 10000000) {
      throw new Error('Data produk tidak valid.')
    }
    if (id && !/^P[A-Za-z0-9_-]{2,30}$/.test(id)) throw new Error('ID produk tidak valid.')

    let imageUrl = String(form.get('image_url') || '').trim()
    const storage = createAdminClient().storage

    if (file instanceof File && file.size > 0) {
      if (file.size > 3 * 1024 * 1024) throw new Error('Ukuran gambar maksimal 3 MB.')
      const allowed = new Map([['image/jpeg','jpg'],['image/png','png'],['image/webp','webp']])
      const ext = allowed.get(file.type)
      if (!ext) throw new Error('Format gambar harus JPG, PNG, atau WebP.')

      uploadedPath = `produk_${randomUUID()}.${ext}`
      const { error: uploadError } = await storage.from('products').upload(uploadedPath, file, {
        contentType: file.type, cacheControl: '3600', upsert: false,
      })
      if (uploadError) throw uploadError
      imageUrl = storage.from('products').getPublicUrl(uploadedPath).data.publicUrl
    }

    const productId = id || `P${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`
    const product = await saveProduct({
      id: productId,
      name,
      brand,
      category,
      unit,
      price,
      stock,
      imageUrl: imageUrl || null,
      description: description || null,
      isActive,
    }, admin.email || 'admin')

    // Cleanup is best-effort: a storage cleanup failure must not turn a
    // committed database save into a reported save failure.
    if (uploadedPath && oldImageUrl) {
      try {
        const oldPath = storagePathFromUrl(oldImageUrl, 'products')
        if (oldPath && oldPath !== uploadedPath) {
          const refs = await prisma.product.findFirst({
            where: { imageUrl: oldImageUrl, id: { not: productId } },
            select: { id: true },
          })
          if (!refs) {
            const { error: removeError } = await storage.from('products').remove([oldPath])
            if (removeError) console.warn('Gagal membersihkan gambar produk lama:', removeError)
          }
        }
      } catch (cleanupError) {
        console.warn('Gagal membersihkan gambar produk lama:', cleanupError)
      }
    }

    return { success: true, product }
  } catch (error) {
    if (uploadedPath) {
      await createAdminClient().storage.from('products').remove([uploadedPath])
    }
    console.error('saveAdminProduct:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Gagal menyimpan produk.' }
  }
}

export async function deleteAdminProduct(productId: string) {
  try {
    await getAdmin()
    if (!/^P[A-Za-z0-9_-]{2,30}$/.test(String(productId))) {
      throw new Error('ID produk tidak valid.')
    }

    const result = await deleteProduct(productId)

    // Remove the old image only after a permanent DB deletion and only when
    // no remaining product references the same URL. Storage cleanup is best-effort.
    if (result.deleted && result.imageUrl) {
      try {
        const imagePath = storagePathFromUrl(result.imageUrl, 'products')
        if (imagePath) {
          const referenced = await prisma.product.findFirst({
            where: { imageUrl: result.imageUrl },
            select: { id: true },
          })

          if (!referenced) {
            const { error } = await createAdminClient().storage
              .from('products')
              .remove([imagePath])
            if (error) console.warn('Gagal membersihkan gambar produk:', error)
          }
        }
      } catch (cleanupError) {
        console.warn('Gagal membersihkan gambar produk:', cleanupError)
      }
    }

    return { success: true, message: result.message }
  } catch (error) {
    console.error('deleteAdminProduct:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Gagal menghapus produk.' }
  }
}
