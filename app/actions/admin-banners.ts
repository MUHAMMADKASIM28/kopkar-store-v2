'use server'

import 'server-only'
import { randomUUID } from 'node:crypto'
import { getAdminSession } from '@/lib/auth/admin-session'
import { createAdminClient } from '@/lib/supabase/admin'

async function getAdminDb() {
  const session = await getAdminSession()
  if (!session) throw new Error('Sesi admin tidak valid.')
  const db = createAdminClient()
  const { data, error } = await db.from('users').select('id').eq('id', session.userId).eq('role', 'admin').maybeSingle()
  if (error || !data) throw new Error('Akses admin ditolak.')
  return db
}

function bannerPath(url: unknown): string | null {
  if (typeof url !== 'string') return null
  const marker = '/storage/v1/object/public/banners/'
  const index = url.indexOf(marker)
  if (index < 0) return null
  try { return decodeURIComponent(url.slice(index + marker.length).split('?')[0]) } catch { return null }
}

export async function getAdminBanners() {
  try {
    const db = await getAdminDb()
    const [{ data: banners, error }, { data: products, error: productError }] = await Promise.all([
      db.from('banners').select('*').order('created_at', { ascending: false }),
      db.from('products').select('id,name,is_active').order('name'),
    ])
    if (error || productError) throw error || productError
    return { success: true, banners: banners || [], products: products || [] }
  } catch (error) {
    console.error('getAdminBanners:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Gagal memuat banner.' }
  }
}

export async function saveAdminBanner(form: FormData) {
  let uploadedPath: string | null = null
  try {
    const db = await getAdminDb()
    const id = String(form.get('id') || '').trim()
    const title = String(form.get('title') || '').trim()
    const link = String(form.get('link') || '/')
    const isActive = String(form.get('is_active')) === 'true'
    const oldImageUrl = String(form.get('old_image_url') || '')
    const file = form.get('image')
    if (!title || title.length > 180 || !['/','/katalog'].includes(link) && !/^\/produk\/[A-Za-z0-9_-]{1,64}$/.test(link)) throw new Error('Data banner tidak valid.')
    if (id && !/^BNR-[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error('ID banner tidak valid.')
    let imageUrl = String(form.get('image_url') || '')
    if (file instanceof File && file.size > 0) {
      if (file.size > 3 * 1024 * 1024) throw new Error('Ukuran gambar maksimal 3 MB.')
      const types = new Map([['image/jpeg','jpg'],['image/png','png'],['image/webp','webp']])
      const ext = types.get(file.type)
      if (!ext) throw new Error('Format gambar harus JPG, PNG, atau WebP.')
      uploadedPath = `banner_${randomUUID()}.${ext}`
      const { error } = await db.storage.from('banners').upload(uploadedPath, file, { contentType: file.type, cacheControl: '3600', upsert: false })
      if (error) throw error
      imageUrl = db.storage.from('banners').getPublicUrl(uploadedPath).data.publicUrl
    }
    if (!imageUrl) throw new Error('Gambar banner wajib dipilih.')
    const payload = { title, link, is_active: isActive, image_url: imageUrl }
    if (id) {
      const { error } = await db.from('banners').update(payload).eq('id', id)
      if (error) throw error
      const oldPath = uploadedPath ? bannerPath(oldImageUrl) : null
      if (oldPath && oldPath !== uploadedPath) {
        const { data: refs, error: refError } = await db.from('banners').select('id').eq('image_url', oldImageUrl).neq('id', id).limit(1)
        if (!refError && (!refs || refs.length === 0)) await db.storage.from('banners').remove([oldPath])
      }
    } else {
      const newId = `BNR-${Date.now()}-${randomUUID().slice(0,8)}`
      const { error } = await db.from('banners').insert({ id: newId, ...payload })
      if (error) throw error
    }
    return { success: true }
  } catch (error) {
    if (uploadedPath) {
      const db = createAdminClient()
      await db.storage.from('banners').remove([uploadedPath])
    }
    console.error('saveAdminBanner:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Gagal menyimpan banner.' }
  }
}

export async function deleteAdminBanner(id: string) {
  try {
    const db = await getAdminDb()
    if (!/^BNR-[A-Za-z0-9_-]{1,80}$/.test(String(id))) throw new Error('ID banner tidak valid.')
    const { data: banner, error: readError } = await db.from('banners').select('image_url').eq('id', id).maybeSingle()
    if (readError || !banner) throw readError || new Error('Banner tidak ditemukan.')
    const { error } = await db.from('banners').delete().eq('id', id)
    if (error) throw error
    const path = bannerPath(banner.image_url)
    if (path) {
      const { data: refs, error: refError } = await db.from('banners').select('id').eq('image_url', banner.image_url).limit(1)
      if (!refError && (!refs || refs.length === 0)) await db.storage.from('banners').remove([path])
    }
    return { success: true }
  } catch (error) {
    console.error('deleteAdminBanner:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Gagal menghapus banner.' }
  }
}
