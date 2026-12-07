'use server'

import { prisma } from '@/lib/db/prisma'
import { getCustomerSession } from '@/lib/auth/customer-session'

export async function getAddresses(_untrustedMemberId?: string) {
  const session = await getCustomerSession()
  if (!session) return []
  const addresses = await prisma.userAddress.findMany({
    where: { memberId: session.memberId },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
  })
  return addresses.map(address => ({
    id: address.id, member_id: address.memberId, label: address.label,
    receiver_name: address.receiverName, phone: address.phone,
    full_address: address.fullAddress, is_default: address.isDefault,
    created_at: address.createdAt.toISOString(), updated_at: address.updatedAt.toISOString(),
  }))
}

export async function saveAddress(_untrustedMemberId: string, formData: any) {
  const session = await getCustomerSession()
  if (!session) return { error: 'Sesi login tidak valid' }

  const label = typeof formData?.label === 'string' ? formData.label.trim().slice(0, 50) : ''
  const receiverName = typeof formData?.receiver_name === 'string' ? formData.receiver_name.trim().slice(0, 150) : ''
  const phone = typeof formData?.phone === 'string' ? formData.phone.replace(/\D/g, '').slice(0, 15) : ''
  const fullAddress = typeof formData?.full_address === 'string' ? formData.full_address.trim().slice(0, 2000) : ''
  const isDefault = formData?.is_default === true

  if (!label || !receiverName || phone.length < 10 || !fullAddress) {
    return { error: 'Data alamat belum lengkap atau tidak valid.' }
  }

  try {
    await prisma.$transaction(async (tx) => {
      if (isDefault) {
        await tx.userAddress.updateMany({
          where: { memberId: session.memberId }, data: { isDefault: false },
        })
      }
      const payload = {
        label, receiverName, phone, fullAddress, isDefault, updatedAt: new Date(),
      }
      if (typeof formData?.id === 'string' && formData.id) {
        const updated = await tx.userAddress.updateMany({
          where: { id: formData.id, memberId: session.memberId }, data: payload,
        })
        if (updated.count === 0) throw new Error('Alamat tidak ditemukan.')
      } else {
        await tx.userAddress.create({ data: { memberId: session.memberId, ...payload } })
      }
    })
    return { success: true }
  } catch (error) {
    console.error('Gagal simpan alamat:', error)
    return { error: 'Gagal menyimpan alamat.' }
  }
}

export async function deleteAddress(_untrustedMemberId: string, id: string) {
  const session = await getCustomerSession()
  if (!session) return { error: 'Sesi login tidak valid' }
  if (!id) return { error: 'Alamat tidak valid' }
  const result = await prisma.userAddress.deleteMany({
    where: { id, memberId: session.memberId },
  })
  if (result.count === 0) return { error: 'Alamat tidak ditemukan.' }
  return { success: true }
}
