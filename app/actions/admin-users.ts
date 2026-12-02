'use server'

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

export async function createAdminAccount(input: {
  email: string
  name: string
  password: string
}) {
  const supabase = await createClient()
  const { data: { user: currentUser }, error: authError } = await supabase.auth.getUser()

  if (authError || !currentUser) {
    return { success: false, error: 'Sesi admin tidak valid. Silakan login kembali.' }
  }

  const { data: currentAdmin, error: adminCheckError } = await supabase
    .from('users')
    .select('id')
    .eq('id', currentUser.id)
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

  const adminClient = createAdminClient()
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
