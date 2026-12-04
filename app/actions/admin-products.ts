'use server'

import 'server-only'
import { randomUUID } from 'node:crypto'
import { getAdminSession } from '@/lib/auth/admin-session'
import { createAdminClient } from '@/lib/supabase/admin'

async function getAdmin() {
  const session = await getAdminSession()
  if (!session) throw new Error('Sesi admin tidak valid.')
  const db = createAdminClient()
  const { data, error } = await db.from('users').select('id,email,role')
    .eq('id', session.userId).eq('role', 'admin').maybeSingle()
  if (error || !data) throw new Error('Akses admin ditolak.')
  return { db, admin: data }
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
    const { db } = await getAdmin()
    const page = Math.max(1, Math.min(10000, Math.floor(Number(input.page) || 1)))
    const limit = Math.max(1, Math.min(100, Math.floor(Number(input.limit) || 20)))
    const search = String(input.search || '').trim().slice(0, 100)
    const status = ['Aktif', 'Nonaktif'].includes(String(input.status)) ? input.status : 'Semua'
    let query = db.from('products').select('*', { count: 'exact' })
    if (search) query = query.or(`name.ilike.%${search.replace(/[,%()]/g, ' ')}%,brand.ilike.%${search.replace(/[,%()]/g, ' ')}%,category.ilike.%${search.replace(/[,%()]/g, ' ')}%`)
    if (status !== 'Semua') query = query.eq('is_active', status === 'Aktif')
    const from = (page - 1) * limit
    const [{ data, count, error }, { data: stats, error: statsError }] = await Promise.all([
      query.order('name', { ascending: true }).range(from, from + limit - 1),
      db.from('products').select('is_active,stock,price'),
    ])
    if (error || statsError) throw error || statsError
    const rows = stats || []
    return { success: true, products: data || [], total: count || 0, stats: {
      total: rows.length,
      active: rows.filter(x => x.is_active).length,
      inactive: rows.filter(x => !x.is_active).length,
      lowStock: rows.filter(x => Number(x.stock) <= 5).length,
      totalValue: rows.reduce((sum, x) => sum + Number(x.price || 0) * Number(x.stock || 0), 0),
    } }
  } catch (error) {
    console.error('getAdminProducts:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Gagal memuat produk.' }
  }
}

export async function exportAdminProducts() {
  try {
    const { db } = await getAdmin()
    const { data, error } = await db.from('products').select('*').order('name')
    if (error) throw error
    return { success: true, products: data || [] }
  } catch (error) {
    console.error('exportAdminProducts:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Gagal ekspor produk.' }
  }
}

export async function saveAdminProduct(form: FormData) {
  let uploadedPath: string | null = null
  try {
    const { db, admin } = await getAdmin()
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
    if (id && !/^P[A-Za-z0-9_-]{4,30}$/.test(id)) throw new Error('ID produk tidak valid.')
    let imageUrl = String(form.get('image_url') || '').trim()
    if (file instanceof File && file.size > 0) {
      if (file.size > 3 * 1024 * 1024) throw new Error('Ukuran gambar maksimal 3 MB.')
      const allowed = new Map([['image/jpeg','jpg'],['image/png','png'],['image/webp','webp']])
      const ext = allowed.get(file.type)
      if (!ext) throw new Error('Format gambar harus JPG, PNG, atau WebP.')
      uploadedPath = `produk_${randomUUID()}. ${ext}`.replace(' ', '')
      const { error: uploadError } = await db.storage.from('products').upload(uploadedPath, file, {
        contentType: file.type, cacheControl: '3600', upsert: false,
      })
      if (uploadError) throw uploadError
      imageUrl = db.storage.from('products').getPublicUrl(uploadedPath).data.publicUrl
    }
    const productId = id || `P${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`
    const { data, error } = await db.rpc('admin_save_product_atomic', {
      p_product_id: productId, p_name: name, p_brand: brand, p_category: category,
      p_unit: unit, p_price: price, p_stock: stock, p_image_url: imageUrl || null,
      p_description: description || null, p_is_active: isActive, p_admin_email: admin.email || 'admin',
    })
    if (error) throw error
    if (uploadedPath && oldImageUrl) {
      const oldPath = storagePathFromUrl(oldImageUrl, 'products')
      if (oldPath && oldPath !== uploadedPath) {
        const { data: refs, error: refError } = await db.from('products').select('id').eq('image_url', oldImageUrl).neq('id', productId).limit(1)
        if (!refError && (!refs || refs.length === 0)) await db.storage.from('products').remove([oldPath])
      }
    }
    return { success: true, product: data }
  } catch (error) {
    if (uploadedPath) {
      const db = createAdminClient()
      await db.storage.from('products').remove([uploadedPath])
    }
    console.error('saveAdminProduct:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Gagal menyimpan produk.' }
  }
}

export async function deleteAdminProduct(productId: string) {
  try {
    const { db } = await getAdmin()
    if (!/^P[A-Za-z0-9_-]{4,30}$/.test(String(productId))) throw new Error('ID produk tidak valid.')
    const { data, error } = await db.rpc('admin_delete_product_atomic', { p_product_id: productId })
    if (error) throw error
    const result = Array.isArray(data) ? data[0] : data
    if (result?.image_path && result?.image_url) { const { data: refs, error: refError } = await db.from('products').select('id').eq('image_url', result.image_url).limit(1); if (!refError && (!refs || refs.length === 0)) await db.storage.from('products').remove([result.image_path]); }
    return { success: true, message: result?.message || 'Produk berhasil diproses.' }
  } catch (error) {
    console.error('deleteAdminProduct:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Gagal menghapus produk.' }
  }
}
