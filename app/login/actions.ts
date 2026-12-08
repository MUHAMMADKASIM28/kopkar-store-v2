'use server'

import { prisma } from '@/lib/db/prisma'
import { cookies, headers } from 'next/headers'
import { isIP } from 'node:net'
import { createHash, randomUUID } from 'node:crypto'
import { signAppJwt } from '@/lib/auth/jwt'

const SESSION_SECONDS = 30 * 24 * 60 * 60
const LOGIN_WINDOW_MS = 15 * 60 * 1000
const MAX_FAILED_ATTEMPTS = 5

export async function loginMember(formData: { no_ang?: unknown, sap?: unknown, nik?: unknown } | null) {
  const no_ang = typeof formData?.no_ang === 'string' ? formData.no_ang.trim() : ''
  const sap = typeof formData?.sap === 'string' ? formData.sap.trim() : ''
  const nik = typeof formData?.nik === 'string' ? formData.nik.trim() : ''
  if (!no_ang || no_ang.length > 80 || sap.length > 80 || nik.length > 80) {
    return { error: 'Data login tidak valid. Periksa kembali Nomor Anggota, SAP, atau NIK.' }
  }
  if (!sap && !nik) return { error: 'Wajib mengisi salah satu: SAP atau NIK' }

  const requestHeaders = await headers()
  const forwardedFor = requestHeaders.get('x-forwarded-for')?.split(',')[0]?.trim()
  const candidateIp = requestHeaders.get('x-real-ip')?.trim() || forwardedFor || null
  const ipAddress = candidateIp && isIP(candidateIp) ? candidateIp : null
  const now = new Date()
  const windowStart = new Date(now.getTime() - LOGIN_WINDOW_MS)

  try {
    const member = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'member:' + no_ang.toLowerCase()}, 0))::text`
      if (ipAddress) {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'ip:' + ipAddress}, 0))::text`
      }

      const accountFailures = await tx.loginAttempt.count({
        where: {
          noAnggota: { equals: no_ang.toLowerCase(), mode: 'insensitive' },
          success: false, attemptedAt: { gte: windowStart },
        },
      })
      const ipFailures = ipAddress
        ? await tx.loginAttempt.count({
            where: { ipAddress, success: false, attemptedAt: { gte: windowStart } },
          })
        : 0
      if (accountFailures >= MAX_FAILED_ATTEMPTS || ipFailures >= 20) return null

      const matchedRows = await tx.$queryRaw<Array<{
        id: string; nama: string; no_anggota: string;
      }>>`
        SELECT id, nama, no_anggota
        FROM public.members
        WHERE lower(trim(coalesce(no_anggota, ''))) = ${no_ang.toLowerCase()}
          AND (
            (${Boolean(sap)} AND lower(trim(coalesce(sap, ''))) = ${sap.toLowerCase()})
            OR
            (${Boolean(nik)} AND lower(trim(coalesce(nik, ''))) = ${nik.toLowerCase()})
          )
        LIMIT 1
      `
      const matched = matchedRows[0] ?? null
      await tx.loginAttempt.create({
        data: {
          noAnggota: no_ang.toLowerCase(), ipAddress,
          success: Boolean(matched), attemptedAt: now,
        },
      })
      return matched ? {
        id: matched.id, nama: matched.nama, noAnggota: matched.no_anggota,
      } : null
    })

    if (!member) {
      const [accountAttempts, ipAttempts] = await Promise.all([
        prisma.loginAttempt.count({ where: { noAnggota: { equals: no_ang.toLowerCase(), mode: 'insensitive' }, success: false, attemptedAt: { gte: windowStart } } }),
        ipAddress ? prisma.loginAttempt.count({ where: { ipAddress, success: false, attemptedAt: { gte: windowStart } } }) : Promise.resolve(0),
      ])
      if (accountAttempts >= MAX_FAILED_ATTEMPTS || ipAttempts >= 20) {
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
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${member.id}, 0))::text`
      await tx.session.deleteMany({ where: { memberId: member.id } })
      await tx.session.create({
        data: {
          token: tokenHash, memberId: member.id, userAgent: userAgent?.slice(0, 500) ?? null,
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
