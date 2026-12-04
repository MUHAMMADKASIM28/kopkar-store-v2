import 'server-only'

import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'

export type AppRole = 'admin' | 'customer'

export type AppJwtClaims = {
  iss: 'kopkar-store'
  aud: 'kopkar-store-web'
  sub: string
  role: AppRole
  sid: string
  iat: number
  exp: number
}

const ISSUER = 'kopkar-store'
const AUDIENCE = 'kopkar-store-web'
const MAX_TTL: Record<AppRole, number> = {
  admin: 12 * 60 * 60,
  customer: 30 * 24 * 60 * 60,
}

function getSigningSecret() {
  const secret = process.env.APP_JWT_SECRET
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('APP_JWT_SECRET belum dikonfigurasi dengan benar (minimal 32 byte).')
  }
  return secret
}

function base64url(value: string | Buffer) {
  return Buffer.from(value).toString('base64url')
}

function sign(input: string) {
  return createHmac('sha256', getSigningSecret()).update(input).digest()
}

export function hashAppToken(token: string) {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export function createAppJwt(subject: string, role: AppRole) {
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(subject)) {
    throw new Error('Identitas pengguna tidak valid untuk membuat sesi.')
  }

  const now = Math.floor(Date.now() / 1000)
  const ttl = MAX_TTL[role]
  const sid = randomUUID()
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const payload: AppJwtClaims = {
    iss: ISSUER,
    aud: AUDIENCE,
    sub: subject,
    role,
    sid,
    iat: now,
    exp: now + ttl,
  }
  const encodedPayload = base64url(JSON.stringify(payload))
  const signingInput = `${header}.${encodedPayload}`
  const signature = sign(signingInput).toString('base64url')

  return {
    token: `${signingInput}.${signature}`,
    sid,
    issuedAt: now,
    expiresAt: new Date((now + ttl) * 1000).toISOString(),
    maxAgeSeconds: ttl,
  }
}

export function verifyAppJwt(token: string | undefined, expectedRole?: AppRole): AppJwtClaims | null {
  if (!token || token.length > 4096) return null
  const parts = token.split('.')
  if (parts.length !== 3 || parts.some((part) => !part)) return null

  try {
    const [encodedHeader, encodedPayload, encodedSignature] = parts
    const header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString('utf8'))
    if (header?.alg !== 'HS256' || header?.typ !== 'JWT') return null

    const signingInput = `${encodedHeader}.${encodedPayload}`
    const expectedSignature = sign(signingInput)
    const receivedSignature = Buffer.from(encodedSignature, 'base64url')
    if (receivedSignature.length !== expectedSignature.length ||
        !timingSafeEqual(receivedSignature, expectedSignature)) return null

    const claims = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as Partial<AppJwtClaims>
    const role = claims.role
    if (claims.iss !== ISSUER || claims.aud !== AUDIENCE) return null
    if (role !== 'admin' && role !== 'customer') return null
    if (expectedRole && role !== expectedRole) return null
    if (typeof claims.sub !== 'string' || !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(claims.sub)) return null
    if (typeof claims.sid !== 'string' || !/^[0-9a-f-]{36}$/i.test(claims.sid)) return null
    if (!Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp)) return null

    const now = Math.floor(Date.now() / 1000)
    const issuedAt = claims.iat as number
    const expiresAt = claims.exp as number
    if (issuedAt > now + 60 || expiresAt <= now || expiresAt <= issuedAt) return null
    if (expiresAt - issuedAt > MAX_TTL[role]) return null

    return claims as AppJwtClaims
  } catch {
    return null
  }
}
