'use server'

import { createAdminClient } from '@/lib/supabase/admin'

export async function getAddresses(memberId: string) {
  if (!memberId) return []
  const supabase = createAdminClient()
  const { data } = await supabase
    .from('user_addresses')
    .select('*')
    .eq('member_id', memberId)
    .order('is_default', { ascending: false })
  return data || []
}

export async function saveAddress(memberId: string, formData: any) {
  if (!memberId) return { error: 'Sesi tidak valid' }
  const supabase = createAdminClient()

  try {
    // 1. Jika dijadikan default, matikan default pada alamat lain
    if (formData.is_default) {
      await supabase
        .from('user_addresses')
        .update({ is_default: false })
        .eq('member_id', memberId)
    }

    const payload = {
      member_id: memberId,
      label: formData.label,
      receiver_name: formData.receiver_name,
      phone: formData.phone,
      full_address: formData.full_address,
      is_default: formData.is_default,
      updated_at: new Date().toISOString()
    }

    // 2. Simpan (Insert baru atau Update)
    if (formData.id) {
      const { error } = await supabase
        .from('user_addresses')
        .update(payload)
        .eq('id', formData.id)
        .eq('member_id', memberId)
      if (error) throw error
    } else {
      // ID akan otomatis dibuat oleh database (UUID)
      const { error } = await supabase
        .from('user_addresses')
        .insert([payload])
      if (error) throw error
    }

    return { success: true }
  } catch (err: any) {
    console.error('Gagal simpan alamat:', err)
    return { error: err.message }
  }
}

export async function deleteAddress(memberId: string, id: string) {
  if (!memberId) return { error: 'Sesi tidak valid' }
  const supabase = createAdminClient()
  
  const { error } = await supabase
    .from('user_addresses')
    .delete()
    .eq('id', id)
    .eq('member_id', memberId)
    
  if (error) return { error: error.message }
  return { success: true }
}