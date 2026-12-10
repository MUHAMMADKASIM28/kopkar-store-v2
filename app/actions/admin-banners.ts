'use server'

import 'server-only'
import { randomUUID } from 'node:crypto'
import { getAdminSession } from '@/lib/auth/admin-session'
import { uploadStorageObject, deleteStorageObject, getPublicStorageUrl, isTrustedStorageUrl, storageObjectKey } from '@/lib/storage/service'
import { hasValidImageSignature } from '@/lib/storage/validation'
import { prisma } from '@/lib/db/prisma'

async function requireAdmin() {
  const session = await getAdminSession()
  if (!session) throw new Error('Sesi admin tidak valid.')
  const admin = await prisma.user.findFirst({
    where: { id: session.userId, role: 'admin' }, select: { id: true },
  })
  if (!admin) throw new Error('Akses admin ditolak.')
}

function toBannerRecord(banner: {
  id: string; title: string | null; link: string | null;
  imageUrl: string; isActive: boolean; createdAt: Date;
}) {
  return {
    id: banner.id, title: banner.title, link: banner.link,
    image_url: getPublicStorageUrl('banners', banner.imageUrl), is_active: banner.isActive,
    created_at: banner.createdAt.toISOString(),
  }
}

export async function getAdminBanners() {
  try {
    await requireAdmin()
    const [banners, products] = await Promise.all([
      prisma.banner.findMany({ orderBy: { createdAt: 'desc' } }),
      prisma.product.findMany({ select: { id: true, name: true, isActive: true }, orderBy: { name: 'asc' } }),
    ])
    return {
      success: true,
      banners: banners.map(toBannerRecord),
      products: products.map(product => ({ id: product.id, name: product.name, is_active: product.isActive })),
    }
  } catch (error) {
    console.error('getAdminBanners:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Gagal memuat banner.' }
  }
}

export async function saveAdminBanner(form: FormData) {
  let uploadedKey: string | null = null
  try {
    await requireAdmin()
    const id = String(form.get('id') || '').trim()
    const title = String(form.get('title') || '').trim()
    const link = String(form.get('link') || '/')
    const isActive = String(form.get('is_active')) === 'true'
    const file = form.get('image')
    if (!title || title.length > 180 ||
        (!['/', '/katalog'].includes(link) && !/^\/produk\/[A-Za-z0-9_-]{1,64}$/.test(link))) {
      throw new Error('Data banner tidak valid.')
    }
    if (id && !/^BNR-[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error('ID banner tidak valid.')

    const existing = id ? await prisma.banner.findUnique({ where: { id } }) : null
    if (id && !existing) throw new Error('Banner tidak ditemukan.')
    let imageUrl = existing?.imageUrl || ''
    if (file instanceof File && file.size > 0) {
      if (file.size > 3 * 1024 * 1024) throw new Error('Ukuran gambar maksimal 3 MB.')
      const types = new Map([['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp']])
      const ext = types.get(file.type)
      if (!ext) throw new Error('Format gambar harus JPG, PNG, atau WebP.')
      if (!(await hasValidImageSignature(file))) throw new Error('Isi file gambar tidak sesuai dengan format yang dipilih.')
      const uploaded = await uploadStorageObject(
        'banners', `banner_${randomUUID()}.${ext}`, file,
        { contentType: file.type, cacheControl: 'public, max-age=31536000, immutable' },
      )
      uploadedKey = uploaded.key
      imageUrl = uploaded.key
    } else if (!existing) {
      const supplied = String(form.get('image_url') || '').trim()
      if (supplied) {
        if (!isTrustedStorageUrl(supplied, 'banners')) {
          throw new Error('URL gambar harus berasal dari penyimpanan yang dikonfigurasi.')
        }
        imageUrl = storageObjectKey(supplied, 'banners')!
      }
    }
    if (!imageUrl) throw new Error('Gambar banner wajib dipilih.')

    let savedId = id
    if (existing) {
      await prisma.banner.update({ where: { id }, data: { title, link, isActive, imageUrl } })
      if (uploadedKey && existing.imageUrl && existing.imageUrl !== imageUrl) {
        // Cleanup is best-effort after the database update has committed.
        // A reference-check failure must never delete the newly saved image.
        try {
          const refs = await prisma.banner.findFirst({
            where: { imageUrl: existing.imageUrl, id: { not: id } }, select: { id: true },
          })
          if (!refs) await deleteStorageObject('banners', existing.imageUrl)
        } catch (error) {
          console.warn('Gagal membersihkan gambar banner lama:', error)
        }
      }
    } else {
      savedId = `BNR-${Date.now()}-${randomUUID().slice(0, 8)}`
      await prisma.banner.create({ data: { id: savedId, title, link, isActive, imageUrl } })
    }
    return {
      success: true,
      banner: {
        id: savedId,
        title,
        link,
        image_url: getPublicStorageUrl('banners', imageUrl),
        is_active: isActive,
        created_at: (existing?.createdAt || new Date()).toISOString(),
      },
    }
  } catch (error) {
    if (uploadedKey) {
      try { await deleteStorageObject('banners', uploadedKey) }
      catch (cleanupError) { console.warn('Gagal membersihkan upload banner:', cleanupError) }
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
    const refs = await prisma.banner.findFirst({ where: { imageUrl: banner.imageUrl }, select: { id: true } })
    if (!refs) {
      try { await deleteStorageObject('banners', banner.imageUrl) }
      catch (error) { console.warn('Gagal membersihkan gambar banner:', error) }
    }
    return { success: true }
  } catch (error) {
    console.error('deleteAdminBanner:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Gagal menghapus banner.' }
  }
}
