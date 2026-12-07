import 'server-only'

import { createHash, randomUUID } from 'node:crypto'
import { cookies } from 'next/headers'
import { prisma } from '@/lib/db/prisma'
import { signAppJwt, verifyAppJwt } from '@/lib/auth/jwt'

const COOKIE_NAME = 'admin_session'
const IDLE_TIMEOUT_MS = 15 * 60 * 1000
const ABSOLUTE_TIMEOUT_SECONDS = 12 * 60 * 60
const TOUCH_INTERVAL_MS = 60 * 1000

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export async function createAdminSession(userId: string): Promise<{ success: boolean; message?: string }> {
  const admin = await prisma.user.findFirst({
    where: { id: userId, role: 'admin' },
    select: { id: true },
  })
  if (!admin) return { success: false, message: 'Akun ini tidak memiliki akses Admin.' }

  const nowSeconds = Math.floor(Date.now() / 1000)
  const sid = randomUUID()
  const token = signAppJwt({
    sub: admin.id, role: 'admin', sid, iat: nowSeconds,
    exp: nowSeconds + ABSOLUTE_TIMEOUT_SECONDS,
    iss: 'kopkar-store', aud: 'kopkar-admin',
  })
  const now = new Date(nowSeconds * 1000)
  const expiresAt = new Date((nowSeconds + ABSOLUTE_TIMEOUT_SECONDS) * 1000)

  try {
    await prisma.adminSession.upsert({
      where: { userId: admin.id },
      create: {
        userId: admin.id, tokenHash: hashToken(token), authSessionId: sid,
        createdAt: now, lastActivity: now, expiresAt,
      },
      update: {
        tokenHash: hashToken(token), authSessionId: sid,
        createdAt: now, lastActivity: now, expiresAt,
      },
    })
  } catch (error) {
    console.error('Gagal membuat sesi admin:', error)
    return { success: false, message: 'Gagal membuat sesi admin. Silakan coba lagi.' }
  }

  const cookieStore = await cookies()
  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true, secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax', path: '/', maxAge: ABSOLUTE_TIMEOUT_SECONDS,
  })
  return { success: true }
}

export async function getAdminSession() {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value
  if (!token || token.length > 4096) return null

  const claims = verifyAppJwt(token, 'kopkar-admin')
  if (!claims || claims.role !== 'admin') {
    cookieStore.delete(COOKIE_NAME)
    return null
  }

  const tokenHash = hashToken(token)
  const [admin, session] = await Promise.all([
    prisma.user.findFirst({ where: { id: claims.sub, role: 'admin' }, select: { id: true } }),
    prisma.adminSession.findFirst({
      where: { userId: claims.sub, tokenHash },
      select: { userId: true, authSessionId: true, tokenHash: true, lastActivity: true, expiresAt: true },
    }),
  ])

  if (!admin || !session || session.authSessionId !== claims.sid || session.tokenHash !== tokenHash) {
    cookieStore.delete(COOKIE_NAME)
    return null
  }

  const now = Date.now()
  const lastActivity = session.lastActivity.getTime()
  const expiresAt = session.expiresAt.getTime()
  if (!Number.isFinite(lastActivity) || !Number.isFinite(expiresAt) ||
      expiresAt <= now || expiresAt <= claims.iat * 1000 || lastActivity <= now - IDLE_TIMEOUT_MS) {
    await prisma.adminSession.deleteMany({ where: { userId: claims.sub, tokenHash } })
    cookieStore.delete(COOKIE_NAME)
    return null
  }

  if (now - lastActivity >= TOUCH_INTERVAL_MS) {
    await prisma.adminSession.updateMany({
      where: { userId: claims.sub, tokenHash, expiresAt: { gt: new Date(now) } },
      data: { lastActivity: new Date(now) },
    })
  }
  return { userId: claims.sub, sessionId: claims.sid }
}

export async function revokeAdminSession() {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value
  if (token) {
    const claims = verifyAppJwt(token, 'kopkar-admin')
    if (claims?.role === 'admin') {
      await prisma.adminSession.deleteMany({
        where: { userId: claims.sub, tokenHash: hashToken(token) },
      })
    }
  }
  cookieStore.delete(COOKIE_NAME)
}
