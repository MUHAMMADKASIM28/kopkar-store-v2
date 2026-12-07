'use server'

import { prisma } from '@/lib/db/prisma'
import { getCustomerSession } from '@/lib/auth/customer-session'

export async function getCartAction(_untrustedMemberId?: string) {
  const session = await getCustomerSession()
  if (!session) return []
  const data = await prisma.cart.findUnique({
    where: { memberId: session.memberId }, select: { cartJson: true },
  })
  return (Array.isArray(data?.cartJson) ? data.cartJson : []) as any[]
}

export async function saveCartAction(_untrustedMemberId: string, cartItems: unknown[]) {
  const session = await getCustomerSession()
  if (!session) return { error: 'Sesi login tidak valid' }
  if (!Array.isArray(cartItems) || cartItems.length > 100) return { error: 'Data keranjang tidak valid' }

  try {
    await prisma.cart.upsert({
      where: { memberId: session.memberId },
      create: { memberId: session.memberId, cartJson: cartItems as never, updatedAt: new Date() },
      update: { cartJson: cartItems as never, updatedAt: new Date() },
    })
    return { success: true }
  } catch (error) {
    console.error('Gagal simpan cart:', error)
    return { error: 'Gagal menyimpan keranjang' }
  }
}

export async function clearCartAction(_untrustedMemberId: string) {
  const session = await getCustomerSession()
  if (!session) return { error: 'Sesi login tidak valid' }
  try {
    await prisma.cart.upsert({
      where: { memberId: session.memberId },
      create: { memberId: session.memberId, cartJson: [] },
      update: { cartJson: [], updatedAt: new Date() },
    })
    return { success: true }
  } catch (error) {
    console.error('Gagal mengosongkan keranjang:', error)
    return { error: 'Gagal mengosongkan keranjang' }
  }
}
