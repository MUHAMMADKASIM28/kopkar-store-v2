'use server'

import { randomUUID } from 'node:crypto'
import { getAdminSession } from '@/lib/auth/admin-session'
import { prisma } from '@/lib/db/prisma'

async function requireAdmin() {
  const session = await getAdminSession()
  if (!session) return null
  const admin = await prisma.user.findFirst({
    where: { id: session.userId, role: 'admin' }, select: { id: true },
  })
  return admin ? session : null
}

export async function createAdminAccount(input: {
  email: string
  name: string
  password: string
}) {
  if (!(await requireAdmin())) {
    return { success: false, error: 'Sesi admin tidak valid. Silakan login kembali.' }
  }

  const email = String(input.email || '').trim().toLowerCase()
  const name = String(input.name || '').trim()
  const password = String(input.password || '')
  if (!/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(email) ||
      email.length > 254 || !name || name.length > 120 ||
      password.length < 12 || password.length > 1024) {
    return { success: false, error: 'Nama, email, dan password minimal 12 karakter wajib diisi.' }
  }

  try {
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'new-admin:' + email}, 0))::text`
      const existing = await tx.user.findFirst({
        where: { email: { equals: email, mode: 'insensitive' } },
        select: { id: true },
      })
      if (existing) throw new Error('Email admin sudah digunakan.')

      const id = randomUUID()
      await tx.user.create({ data: { id, email, name, role: 'admin' } })
      await tx.$executeRaw`
        INSERT INTO public.admin_credentials(user_id, password_hash, updated_at)
        VALUES (${id}::uuid, extensions.crypt(${password}, extensions.gen_salt('bf', 12)), now())
      `
    })
    return { success: true }
  } catch (error) {
    console.error('Gagal membuat akun admin:', error)
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Gagal membuat akun admin.',
    }
  }
}

export async function getAdminUsers() {
  if (!(await requireAdmin())) {
    return { success: false, error: 'Sesi admin tidak valid.' }
  }
  try {
    const users = await prisma.user.findMany({
      where: { role: 'admin' },
      select: { id: true, email: true, name: true, role: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    })
    return {
      success: true,
      users: users.map(user => ({
        id: user.id, email: user.email, name: user.name,
        role: user.role, created_at: user.createdAt.toISOString(),
      })),
    }
  } catch (error) {
    console.error('Gagal mengambil daftar admin:', error)
    return { success: false, error: 'Gagal memuat daftar admin.' }
  }
}

export async function updateAdminUser(input: { email: string; name: string }) {
  if (!(await requireAdmin())) {
    return { success: false, error: 'Sesi admin tidak valid.' }
  }
  const email = String(input.email || '').trim().toLowerCase()
  const name = String(input.name || '').trim()
  if (!email || email.length > 254 || !name || name.length > 120) {
    return { success: false, error: 'Nama dan email admin tidak valid.' }
  }
  try {
    const result = await prisma.user.updateMany({
      where: { email, role: 'admin' }, data: { name },
    })
    if (result.count === 0) return { success: false, error: 'Admin tidak ditemukan.' }
    return { success: true }
  } catch (error) {
    console.error('Gagal memperbarui data admin:', error)
    return { success: false, error: 'Gagal memperbarui data admin.' }
  }
}
