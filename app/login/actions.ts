'use server'

import { prisma } from '@/lib/db/prisma'
import { cookies, headers } from 'next/headers'
import { isIP } from 'node:net'
import { createHash, randomUUID } from 'node:crypto'
import { signAppJwt } from '@/lib/auth/jwt'

const SESSION_SECONDS = 30 * 24 * 60 * 60
const LOGIN_WINDOW_MS = 15 * 60 * 1000
const MAX_FAILED_ATTEMPTS = 5

export async function loginMember(formData: { no_ang: string, sap: string, nik: string }) {
  const no_ang = formData.no_ang?.trim() ?? ''
  const sap = formData.sap?.trim() ?? ''
  const nik = formData.nik?.trim() ?? ''
  if (!no_ang) return { error: 'Nomor Anggota wajib diisi' }
  if (!sap && !nik) return { error: 'Wajib mengisi salah satu: SAP atau NIK' }

  const requestHeaders = await headers()
  const forwardedFor = requestHeaders.get('x-forwarded-for')?.split(',')[0]?.trim()
  const candidateIp = requestHeaders.get('x-real-ip')?.trim() || forwardedFor || null
  const ipAddress = candidateIp && isIP(candidateIp) ? candidateIp : null
  const now = new Date()
  const windowStart = new Date(now.getTime() - LOGIN_WINDOW_MS)

  try {
    const member = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${no_ang}), hashtext(${ipAddress || 'unknown'}))`
      const failures = await tx.loginAttempt.count({
        where: {
          noAnggota: no_ang, success: false, attemptedAt: { gte: windowStart },
          ...(ipAddress ? { ipAddress } : {}),
        },
      })
      if (failures >= MAX_FAILED_ATTEMPTS) return null

      const matched = await tx.member.findFirst({
        where: {
          noAnggota: no_ang,
          ...(sap ? { sap } : { nik }),
        },
        select: { id: true, nama: true, noAnggota: true },
      })
      await tx.loginAttempt.create({
        data: { noAnggota: no_ang, ipAddress, success: Boolean(matched), attemptedAt: now },
      })
      return matched
    })

    if (!member) {
      const attempts = await prisma.loginAttempt.count({
        where: { noAnggota: no_ang, success: false, attemptedAt: { gte: windowStart },
          ...(ipAddress ? { ipAddress } : {}) },
      })
      if (attempts >= MAX_FAILED_ATTEMPTS) {
        return { error: 'Terlalu banyak percobaan login. Silakan coba kembali setelah 15 menit.' }
      }
      return { error: 'Data tidak cocok. Periksa kembali Nomor Anggota dan SAP atau NIK Anda.' }
    }

    const nowSeconds = Math.floor(Date.now() / 1000)
    const token = signAppJwt({
      sub: member.id, role: 'customer', sid: randomUUID(), iat: nowSeconds,
      exp: nowSeconds + SESSION_SECONDS, iss: 'kopkar-store', aud: 'kopkar-customer',
    })
    const tokenHash = createHash('sha256').update(token).digest('hex')
    const userAgent = requestHeaders.get('user-agent')

    await prisma.$transaction(async (tx) => {
      await tx.session.deleteMany({ where: { memberId: member.id } })
      await tx.session.create({
        data: {
          token: tokenHash, memberId: member.id, userAgent,
          ipAddress, expiresAt: new Date((nowSeconds + SESSION_SECONDS) * 1000),
          lastActivity: new Date(nowSeconds * 1000),
        },
      })
    })

    const cookieStore = await cookies()
    cookieStore.set('customer_session', token, {
      httpOnly: true, secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax', maxAge: SESSION_SECONDS, path: '/',
    })
    return { success: true, member: { id: member.id, nama: member.nama, no_anggota: member.noAnggota } }
  } catch (error) {
    console.error('Member authentication error:', error)
    return { error: 'Layanan login sedang terganggu. Silakan coba kembali.' }
  }
}
