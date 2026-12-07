'use server'

import 'server-only'
import { randomUUID } from 'node:crypto'
import { getAdminSession } from '@/lib/auth/admin-session'
import { createAdminClient } from '@/lib/supabase/admin'
import { prisma } from '@/lib/db/prisma'

async function requireAdmin() {
  const session = await getAdminSession()
  if (!session) throw new Error('Sesi admin tidak valid.')
  const admin = await prisma.user.findFirst({
    where: { id: session.userId, role: 'admin' }, select: { id: true },
  })
  if (!admin) throw new Error('Akses admin ditolak.')
}

function bannerPath(url: unknown): string | null {
  if (typeof url !== 'string') return null
  const marker = '/storage/v1/object/public/banners/'
  const index = url.indexOf(marker)
  if (index < 0) return null
  try { return decodeURIComponent(url.slice(index + marker.length).split('?')[0]) } catch { return null }
}

function toBannerRecord(banner: {
  id: string; title: string | null; link: string | null;
  imageUrl: string; isActive: boolean; createdAt: Date;
}) {
  return {
    id: banner.id, title: banner.title, link: banner.link,
    image_url: banner.imageUrl, is_active: banner.isActive,
    created_at: banner.createdAt.toISOString(),
  }
}

export async function getAdminBanners() {
  try {
    await requireAdmin()
    const [banners, products] = await Promise.all([
      prisma.banner.findMany({ orderBy: { createdAt: 'desc' } }),
      prisma.product.findMany({
        select: { id: true, name: true, isActive: true },
        orderBy: { name: 'asc' },
      }),
    ])
    return {
      success: true,
      banners: banners.map(toBannerRecord),
      products: products.map(product => ({
        id: product.id, name: product.name, is_active: product.isActive,
      })),
    }
  } catch (error) {
    console.error('getAdminBanners:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Gagal memuat banner.' }
  }
}

export async function saveAdminBanner(form: FormData) {
  let uploadedPath: string | null = null
  try {
    await requireAdmin()
    const id = String(form.get('id') || '').trim()
    const title = String(form.get('title') || '').trim()
    const link = String(form.get('link') || '/')
    const isActive = String(form.get('is_active')) === 'true'
    const oldImageUrl = String(form.get('old_image_url') || '')
    const file = form.get('image')
    if (!title || title.length > 180 ||
        (!['/', '/katalog'].includes(link) && !/^\/produk\/[A-Za-z0-9_-]{1,64}$/.test(link))) {
      throw new Error('Data banner tidak valid.')
    }
    if (id && !/^BNR-[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error('ID banner tidak valid.')

    let imageUrl = String(form.get('image_url') || '').trim()
    const storage = createAdminClient().storage
    if (file instanceof File && file.size > 0) {
      if (file.size > 3 * 1024 * 1024) throw new Error('Ukuran gambar maksimal 3 MB.')
      const types = new Map([['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp']])
      const ext = types.get(file.type)
      if (!ext) throw new Error('Format gambar harus JPG, PNG, atau WebP.')
      uploadedPath = `banner_${randomUUID()}.${ext}`
      const { error } = await storage.from('banners').upload(uploadedPath, file, {
        contentType: file.type, cacheControl: '3600', upsert: false,
      })
      if (error) throw error
      imageUrl = storage.from('banners').getPublicUrl(uploadedPath).data.publicUrl
    }
    if (!imageUrl) throw new Error('Gambar banner wajib dipilih.')

    if (id) {
      const current = await prisma.banner.findUnique({ where: { id }, select: { id: true } })
      if (!current) throw new Error('Banner tidak ditemukan.')
      await prisma.banner.update({
        where: { id }, data: { title, link, isActive, imageUrl },
      })
      const oldPath = uploadedPath ? bannerPath(oldImageUrl) : null
      if (oldPath && oldPath !== uploadedPath) {
        const refs = await prisma.banner.findFirst({
          where: { imageUrl: oldImageUrl, id: { not: id } }, select: { id: true },
        })
        if (!refs) {
          const { error } = await storage.from('banners').remove([oldPath])
          if (error) console.warn('Gagal membersihkan gambar banner lama:', error)
        }
      }
    } else {
      const newId = `BNR-${Date.now()}-${randomUUID().slice(0, 8)}`
      await prisma.banner.create({ data: { id: newId, title, link, isActive, imageUrl } })
    }
    return { success: true }
  } catch (error) {
    if (uploadedPath) {
      try {
        const { error: cleanupError } = await createAdminClient().storage.from('banners').remove([uploadedPath])
        if (cleanupError) console.warn('Gagal membersihkan upload banner:', cleanupError)
      } catch (cleanupError) {
        console.warn('Gagal membersihkan upload banner:', cleanupError)
      }
    }
    console.error('saveAdminBanner:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Gagal menyimpan banner.' }
  }
}

export async function deleteAdminBanner(id: string) {
  try {
    await requireAdmin()
    const safeId = String(id || '').trim()
    if (!/^BNR-[A-Za-z0-9_-]{1,80}$/.test(safeId)) throw new Error('ID banner tidak valid.')
    const banner = await prisma.banner.findUnique({ where: { id: safeId } })
    if (!banner) throw new Error('Banner tidak ditemukan.')
    await prisma.banner.delete({ where: { id: safeId } })

    const path = bannerPath(banner.imageUrl)
    if (path) {
      const refs = await prisma.banner.findFirst({
        where: { imageUrl: banner.imageUrl }, select: { id: true },
      })
      if (!refs) {
        const { error } = await createAdminClient().storage.from('banners').remove([path])
        if (error) console.warn('Gagal membersihkan gambar banner:', error)
      }
    }
    return { success: true }
  } catch (error) {
    console.error('deleteAdminBanner:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Gagal menghapus banner.' }
  }
}
