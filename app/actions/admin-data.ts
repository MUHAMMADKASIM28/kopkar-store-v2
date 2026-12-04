'use server'

import { getAdminSession } from '@/lib/auth/admin-session'
import { createAdminClient } from '@/lib/supabase/admin'
import { randomBytes } from 'node:crypto'
import { createClient } from '@/lib/supabase/server'

const ADMIN_TABLES = new Set([
  'orders',
  'order_items',
  'products',
  'stock_movements',
  'banners',
  'discounts',
  'users',
])

type Filter = {
  column: string
  op: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'is' | 'in' | 'ilike'
  value: unknown
}

type QueryOptions = {
  columns?: string
  filters?: Filter[]
  search?: { columns: string[]; value: string }
  orderBy?: string
  ascending?: boolean
  limit?: number
  from?: number
  to?: number
  count?: 'exact' | 'planned' | 'estimated'
  head?: boolean
}

function isSafeIdentifier(value: string) {
  return /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(value)
}

function applyFilters(query: any, filters: Filter[] = []) {
  let result = query
  for (const filter of filters) {
    if (!filter || !isSafeIdentifier(filter.column)) {
      throw new Error('Kolom filter tidak valid.')
    }
    switch (filter.op) {
      case 'eq': result = result.eq(filter.column, filter.value); break
      case 'neq': result = result.neq(filter.column, filter.value); break
      case 'gt': result = result.gt(filter.column, filter.value); break
      case 'gte': result = result.gte(filter.column, filter.value); break
      case 'lt': result = result.lt(filter.column, filter.value); break
      case 'lte': result = result.lte(filter.column, filter.value); break
      case 'is': result = result.is(filter.column, filter.value); break
      case 'in':
        if (!Array.isArray(filter.value) || filter.value.length > 500) {
          throw new Error('Filter daftar tidak valid.')
        }
        result = result.in(filter.column, filter.value)
        break
      case 'ilike': result = result.ilike(filter.column, String(filter.value ?? '').slice(0, 200)); break
      default: throw new Error('Operator filter tidak diizinkan.')
    }
  }
  return result
}

async function requireAdmin() {
  const session = await getAdminSession()
  if (!session) throw new Error('Sesi Admin tidak valid. Silakan login kembali.')
  return session
}

export async function adminSelect(table: string, options: QueryOptions = {}) {
  try {
    await requireAdmin()
    if (!ADMIN_TABLES.has(table)) throw new Error('Tabel tidak diizinkan.')
    const client = createAdminClient()
    let query: any = client.from(table).select(options.columns || '*', {
      count: options.count,
      head: options.head,
    })
    query = applyFilters(query, options.filters)
    if (options.search?.value?.trim()) {
      const columns = options.search.columns.filter(isSafeIdentifier).slice(0, 5)
      const term = options.search.value.trim().slice(0, 100).replace(/[^\p{L}\p{N}\s._-]/gu, ' ')
      if (columns.length && term) {
        query = query.or(columns.map((column) => `${column}.ilike.%${term}%`).join(','))
      }
    }
    if (options.orderBy) {
      if (!isSafeIdentifier(options.orderBy)) throw new Error('Kolom pengurutan tidak valid.')
      query = query.order(options.orderBy, { ascending: options.ascending ?? true })
    }
    if (Number.isInteger(options.from) && Number.isInteger(options.to)) {
      const from = Math.max(0, options.from as number)
      const to = Math.min(5000, Math.max(from, options.to as number))
      query = query.range(from, to)
    } else if (Number.isInteger(options.limit)) {
      query = query.limit(Math.max(1, Math.min(1000, options.limit as number)))
    }
    const { data, error, count } = await query
    if (error) throw error
    return { data: data ?? [], count: count ?? null, error: null }
  } catch (error: any) {
    console.error('Admin select failed:', error)
    return { data: null, count: null, error: { message: error?.message || 'Gagal membaca data.' } }
  }
}

export async function adminMutate(
  table: string,
  operation: 'insert' | 'update' | 'delete',
  options: { payload?: unknown; filters?: Filter[]; returning?: boolean }
) {
  try {
    await requireAdmin()
    if (!ADMIN_TABLES.has(table)) throw new Error('Tabel tidak diizinkan.')
    if (operation !== 'insert' && (!options.filters || options.filters.length === 0)) {
      throw new Error('Perubahan data wajib memiliki filter.')
    }
    const client = createAdminClient()
    let query: any
    if (operation === 'insert') {
      if (!options.payload) throw new Error('Data yang akan disimpan kosong.')
      query = client.from(table).insert(options.payload as any)
    } else if (operation === 'update') {
      if (!options.payload || typeof options.payload !== 'object' || Array.isArray(options.payload)) {
        throw new Error('Data perubahan tidak valid.')
      }
      query = applyFilters(client.from(table).update(options.payload as any), options.filters)
    } else {
      query = applyFilters(client.from(table).delete(), options.filters)
    }
    if (options.returning) query = query.select('*')
    const { data, error } = await query
    if (error) throw error
    return { data: data ?? null, error: null }
  } catch (error: any) {
    console.error('Admin mutation failed:', error)
    return { data: null, error: { message: error?.message || 'Gagal menyimpan data.' } }
  }
}

function getImageExtension(file: File) {
  return ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as Record<string, string>)[file.type]
}

async function hasValidImageSignature(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const jpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  const png = bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
  const webp = bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
  return jpeg || png || webp
}

export async function adminStorageUpload(bucket: 'products' | 'banners', path: string, file: File) {
  try {
    await requireAdmin()
    if (!['products', 'banners'].includes(bucket)) throw new Error('Bucket tidak diizinkan.')
    if (!file || file.size <= 0 || file.size > 3 * 1024 * 1024 || !getImageExtension(file)) {
      throw new Error('Gambar harus JPG, PNG, atau WebP maksimal 3 MB.')
    }
    if (!(await hasValidImageSignature(file))) throw new Error('Isi file bukan gambar yang valid.')
    if (!/^[a-zA-Z0-9_-]{1,120}\.(jpg|png|webp)$/i.test(path)) {
      throw new Error('Nama file tidak valid.')
    }
    const client = createAdminClient()
    const { error } = await client.storage.from(bucket).upload(path, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type,
    })
    if (error) throw error
    const { data } = client.storage.from(bucket).getPublicUrl(path)
    return { success: true, path, publicUrl: data.publicUrl, error: null }
  } catch (error: any) {
    console.error('Admin storage upload failed:', error)
    return { success: false, path: null, publicUrl: null, error: error?.message || 'Gagal mengunggah gambar.' }
  }
}

export async function adminStorageRemove(bucket: 'products' | 'banners', paths: string[]) {
  try {
    await requireAdmin()
    if (!['products', 'banners'].includes(bucket)) throw new Error('Bucket tidak diizinkan.')
    if (!Array.isArray(paths) || paths.length < 1 || paths.length > 20 ||
      paths.some((path) => typeof path !== 'string' || !/^[a-zA-Z0-9_./-]{1,300}$/.test(path) || path.includes('..'))) {
      throw new Error('Lokasi file tidak valid.')
    }
    const { error } = await createAdminClient().storage.from(bucket).remove(paths)
    if (error) throw error
    return { success: true, error: null }
  } catch (error: any) {
    console.error('Admin storage removal failed:', error)
    return { success: false, error: error?.message || 'Gagal menghapus file.' }
  }
}

/**
 * Uses the authenticated Admin's Supabase session as a second check inside the
 * existing SECURITY DEFINER RPC, in addition to the application session check.
 */
export async function recordManualSale(input: Record<string, unknown>) {
  try {
    const session = await requireAdmin()
    const adminClient = createAdminClient()
    const { data: admin, error: adminError } = await adminClient
      .from('users')
      .select('email')
      .eq('id', session.userId)
      .eq('role', 'admin')
      .maybeSingle()
    if (adminError || !admin) throw new Error('Akun Admin tidak dapat diverifikasi.')

    const client = await createClient()
    const { data, error } = await client.rpc('record_manual_sale_atomic', {
      ...input,
      p_admin_email: admin.email,
    } as any)
    if (error) throw error
    return { success: true, data, error: null }
  } catch (error: any) {
    console.error('Manual sale failed:', error)
    return { success: false, data: null, error: error?.message || 'Gagal mencatat penjualan toko.' }
  }
}

export async function saveProduct(input: {
  id?: string
  name: string
  brand: string
  category: string
  unit: string
  price: number
  stock: number
  image_url: string
  description: string
  is_active: boolean
}) {
  try {
    const session = await requireAdmin()
    const client = createAdminClient()
    const { data: admin, error: adminError } = await client
      .from('users')
      .select('email')
      .eq('id', session.userId)
      .eq('role', 'admin')
      .maybeSingle()
    if (adminError || !admin) throw new Error('Akun Admin tidak dapat diverifikasi.')

    const id = input.id || `P${randomBytes(4).toString('hex').slice(0, 6).toUpperCase()}`
    const { data, error } = await client.rpc('admin_save_product', {
      p_id: id,
      p_name: input.name,
      p_brand: input.brand,
      p_category: input.category,
      p_unit: input.unit,
      p_price: input.price,
      p_stock: input.stock,
      p_image_url: input.image_url,
      p_description: input.description,
      p_is_active: input.is_active,
      p_user_email: admin.email,
    })
    if (error) throw error
    if (!data?.success) throw new Error(data?.error || 'Gagal menyimpan produk.')
    return { success: true, id, error: null }
  } catch (error: any) {
    console.error('Admin product save failed:', error)
    return { success: false, id: null, error: error?.message || 'Gagal menyimpan produk.' }
  }
}
