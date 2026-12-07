'use server'

import { createHash } from 'node:crypto'
import { prisma } from '@/lib/db/prisma'
import { cookies } from 'next/headers'
import { getCustomerSession } from '@/lib/auth/customer-session'
import { getAdminSession, revokeAdminSession } from '@/lib/auth/admin-session'

export async function getCurrentUser() {
  const adminSession = await getAdminSession()
  if (adminSession) {
    const admin = await prisma.user.findFirst({
      where: { id: adminSession.userId, role: 'admin' },
      select: { id: true, email: true, name: true, role: true },
    })
    if (admin) return { ...admin, type: 'admin' }
  }

  const customerSession = await getCustomerSession()
  if (!customerSession) return null
  const member = await prisma.member.findUnique({
    where: { id: customerSession.memberId },
    select: { id: true, nama: true, noAnggota: true, unitKerja: true, bulanTahunMasuk: true },
  })
  if (!member) return null
  return {
    id: member.id, name: member.nama, no_anggota: member.noAnggota,
    unit_kerja: member.unitKerja, bulan_tahun_masuk: member.bulanTahunMasuk,
    role: 'customer', type: 'customer',
  }
}

export async function refreshCustomerActivity(): Promise<boolean> {
  return Boolean(await getCustomerSession())
}

export async function logoutUser() {
  await revokeAdminSession()
  const cookieStore = await cookies()
  const token = cookieStore.get('customer_session')?.value
  if (token) {
    const claims = token.split('.').length === 3
    const sessionToken = claims ? createHash('sha256').update(token).digest('hex') : token
    await prisma.session.deleteMany({ where: { token: sessionToken } })
  }
  for (const cookie of cookieStore.getAll()) {
    if (cookie.name === 'customer_session' || cookie.name.startsWith('sb-')) {
      cookieStore.delete(cookie.name)
    }
  }
}
