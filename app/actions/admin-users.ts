'use server'

import { getAdminSession } from '@/lib/auth/admin-session'
import { createAdminClient } from '@/lib/supabase/admin'

export async function createAdminAccount(input: {
  email: string
  name: string
  password: string
}) {
  const session = await getAdminSession()
  if (!session) {
    return { success: false, error: 'Sesi admin tidak valid. Silakan login kembali.' }
  }

  const adminClient = createAdminClient()
  const { data: currentAdmin, error: adminCheckError } = await adminClient
    .from('users')
    .select('id')
    .eq('id', session.userId)
    .eq('role', 'admin')
    .maybeSingle()

  if (adminCheckError || !currentAdmin) {
    return { success: false, error: 'Anda tidak memiliki izin untuk menambahkan admin.' }
  }

  const email = String(input.email || '').trim().toLowerCase()
  const name = String(input.name || '').trim()
  const password = String(input.password || '')

  if (!email || !name || password.length < 8) {
    return { success: false, error: 'Nama, email, dan password minimal 8 karakter wajib diisi.' }
  }

  const { data, error } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name },
  })

  if (error || !data.user) {
    return { success: false, error: error?.message || 'Gagal membuat akun autentikasi.' }
  }

  const { error: insertError } = await adminClient
    .from('users')
    .insert({
      id: data.user.id,
      email,
      name,
      role: 'admin',
    })

  if (insertError) {
    await adminClient.auth.admin.deleteUser(data.user.id)
    return { success: false, error: insertError.message || 'Gagal menyimpan data admin.' }
  }

  return { success: true }
}


export async function getAdminUsers() {
  const session = await getAdminSession()
  if (!session) return { success: false, error: 'Sesi admin tidak valid.' }

  const adminClient = createAdminClient()
  const { data: currentAdmin, error: authError } = await adminClient
    .from('users')
    .select('id')
    .eq('id', session.userId)
    .eq('role', 'admin')
    .maybeSingle()

  if (authError || !currentAdmin) {
    return { success: false, error: 'Anda tidak memiliki izin untuk melihat daftar admin.' }
  }

  const { data, error } = await adminClient
    .from('users')
    .select('id, email, name, role, created_at')
    .eq('role', 'admin')
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Gagal mengambil daftar admin:', error)
    return { success: false, error: 'Gagal memuat daftar admin.' }
  }

  return { success: true, users: data || [] }
}

export async function updateAdminUser(input: { email: string; name: string }) {
  const session = await getAdminSession()
  if (!session) return { success: false, error: 'Sesi admin tidak valid.' }

  const email = String(input.email || '').trim().toLowerCase()
  const name = String(input.name || '').trim()
  if (!email || !name || name.length > 120) {
    return { success: false, error: 'Nama dan email admin tidak valid.' }
  }

  const adminClient = createAdminClient()
  const { data: currentAdmin, error: authError } = await adminClient
    .from('users')
    .select('id')
    .eq('id', session.userId)
    .eq('role', 'admin')
    .maybeSingle()

  if (authError || !currentAdmin) {
    return { success: false, error: 'Anda tidak memiliki izin untuk mengubah data admin.' }
  }

  const { error } = await adminClient
    .from('users')
    .update({ name })
    .eq('email', email)
    .eq('role', 'admin')

  if (error) {
    console.error('Gagal memperbarui data admin:', error)
    return { success: false, error: 'Gagal memperbarui data admin.' }
  }

  return { success: true }
}
