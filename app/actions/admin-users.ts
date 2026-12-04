'use server'

import { randomUUID } from 'node:crypto'
import { getAdminSession } from '@/lib/auth/admin-session'
import { createAdminClient } from '@/lib/supabase/admin'
import { hashPassword } from '@/lib/auth/password'

function normalizeEmail(value: unknown) {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

export async function createAdminAccount(input: {
  email: string
  name: string
  password: string
}) {
  const session = await getAdminSession()
  if (!session) return { success: false, error: 'Sesi Admin tidak valid. Silakan login kembali.' }

  const email = normalizeEmail(input.email)
  const name = String(input.name || '').trim()
  const password = String(input.password || '')
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !name || name.length > 150 || password.length < 12 || password.length > 256) {
    return { success: false, error: 'Nama, email valid, dan password minimal 12 karakter wajib diisi.' }
  }

  try {
    const client = createAdminClient()
    const passwordHash = await hashPassword(password)
    const { error } = await client.from('users').insert({
      id: randomUUID(),
      email,
      name,
      role: 'admin',
      password_hash: passwordHash,
    })
    if (error) {
      if (error.code === '23505') return { success: false, error: 'Email Admin sudah digunakan.' }
      console.error('Gagal membuat akun Admin:', error)
      return { success: false, error: 'Gagal membuat akun Admin.' }
    }
    return { success: true }
  } catch (error: any) {
    console.error('Gagal membuat akun Admin:', error)
    return { success: false, error: error?.message || 'Gagal membuat akun Admin.' }
  }
}

export async function updateAdminAccount(input: {
  currentEmail: string
  email: string
  name: string
  password?: string
}) {
  const session = await getAdminSession()
  if (!session) return { success: false, error: 'Sesi Admin tidak valid. Silakan login kembali.' }

  const currentEmail = normalizeEmail(input.currentEmail)
  const email = normalizeEmail(input.email)
  const name = String(input.name || '').trim()
  const password = typeof input.password === 'string' ? input.password : ''

  if (!currentEmail || !email || email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name || name.length > 150) {
    return { success: false, error: 'Nama atau email tidak valid.' }
  }
  if (password && (password.length < 12 || password.length > 256)) {
    return { success: false, error: 'Password baru minimal 12 karakter.' }
  }

  try {
    const payload: Record<string, unknown> = { email, name }
    if (password) payload.password_hash = await hashPassword(password)

    const { error } = await createAdminClient()
      .from('users')
      .update(payload)
      .eq('email', currentEmail)
      .eq('role', 'admin')

    if (error) {
      if (error.code === '23505') return { success: false, error: 'Email Admin sudah digunakan.' }
      console.error('Gagal memperbarui akun Admin:', error)
      return { success: false, error: 'Gagal memperbarui akun Admin.' }
    }
    return { success: true }
  } catch (error: any) {
    console.error('Gagal memperbarui akun Admin:', error)
    return { success: false, error: error?.message || 'Gagal memperbarui akun Admin.' }
  }
}
