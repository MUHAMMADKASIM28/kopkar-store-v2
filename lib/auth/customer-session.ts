import 'server-only'

import { createHash } from 'node:crypto'
import { cookies } from 'next/headers'
import { prisma } from '@/lib/db/prisma'
import { verifyAppJwt } from '@/lib/auth/jwt'

const IDLE_TIMEOUT_MS = 30 * 60 * 1000
const TOUCH_INTERVAL_MS = 60 * 1000

export type CustomerSession = {
  token: string
  memberId: string
  expiresAt: string
}

export async function getCustomerSession(): Promise<CustomerSession | null> {
  const cookieStore = await cookies()
  const token = cookieStore.get('customer_session')?.value
  if (!token || token.length > 4096) return null

  const claims = verifyAppJwt(token, 'kopkar-customer')
  const isLegacyToken = !claims && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token)
  if ((!claims || claims.role !== 'customer') && !isLegacyToken) {
    cookieStore.delete('customer_session')
    return null
  }

  const lookupToken = claims ? createHash('sha256').update(token).digest('hex') : token
  const session = await prisma.session.findUnique({
    where: { token: lookupToken },
    select: { token: true, memberId: true, expiresAt: true, lastActivity: true },
  })

  if (!session || (claims && session.memberId !== claims.sub)) {
    cookieStore.delete('customer_session')
    return null
  }

  const now = Date.now()
  if (session.expiresAt.getTime() <= now || session.lastActivity.getTime() <= now - IDLE_TIMEOUT_MS) {
    await prisma.session.deleteMany({ where: { token: lookupToken } })
    cookieStore.delete('customer_session')
    return null
  }

  if (now - session.lastActivity.getTime() >= TOUCH_INTERVAL_MS) {
    await prisma.session.updateMany({
      where: { token: lookupToken, expiresAt: { gt: new Date(now) } },
      data: { lastActivity: new Date(now) },
    })
  }

  return { token, memberId: session.memberId, expiresAt: session.expiresAt.toISOString() }
}
