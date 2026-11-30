'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { getCustomerSession } from '@/lib/auth/customer-session'

export async function getAddresses(_untrustedMemberId?: string) {
  const session = await getCustomerSession()
  if (!session) return []

  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('user_addresses')
    .select('*')
    .eq('member_id', session.memberId)
    .order('is_default', { ascending: false })

  if (error) {
    console.error('Gagal mengambil alamat:', error)
    return []
  }
  return data || []
}

export async function saveAddress(_untrustedMemberId: string, formData: any) {
  const session = await getCustomerSession()
  if (!session) return { error: 'Sesi login tidak valid' }

  const label = typeof formData?.label === 'string' ? formData.label.trim().slice(0, 50) : ''
  const receiver_name = typeof formData?.receiver_name === 'string' ? formData.receiver_name.trim().slice(0, 150) : ''
  const phone = typeof formData?.phone === 'string' ? formData.phone.replace(/\D/g, '').slice(0, 15) : ''
  const full_address = typeof formData?.full_address === 'string' ? formData.full_address.trim().slice(0, 2000) : ''
  const is_default = formData?.is_default === true

  if (!label || !receiver_name || phone.length < 10 || !full_address) {
    return { error: 'Data alamat belum lengkap atau tidak valid.' }
  }

  const supabase = createAdminClient()

  try {
    if (is_default) {
      const { error } = await supabase
        .from('user_addresses')
        .update({ is_default: false })
        .eq('member_id', session.memberId)
      if (error) throw error
    }

    const payload = {
      member_id: session.memberId,
      label,
      receiver_name,
      phone,
      full_address,
      is_default,
      updated_at: new Date().toISOString()
    }

    if (typeof formData?.id === 'string' && formData.id) {
      const { error } = await supabase
        .from('user_addresses')
        .update(payload)
        .eq('id', formData.id)
        .eq('member_id', session.memberId)
      if (error) throw error
    } else {
      const { error } = await supabase.from('user_addresses').insert(payload)
      if (error) throw error
    }

    return { success: true }
  } catch (err: any) {
    console.error('Gagal simpan alamat:', err)
    return { error: 'Gagal menyimpan alamat.' }
  }
}

export async function deleteAddress(_untrustedMemberId: string, id: string) {
  const session = await getCustomerSession()
  if (!session) return { error: 'Sesi login tidak valid' }
  if (!id) return { error: 'Alamat tidak valid' }

  const supabase = createAdminClient()
  const { error } = await supabase
    .from('user_addresses')
    .delete()
    .eq('id', id)
    .eq('member_id', session.memberId)

  if (error) return { error: 'Gagal menghapus alamat.' }
  return { success: true }
}
