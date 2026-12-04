import { createHmac, timingSafeEqual } from 'node:crypto'

export type AppJwtClaims = {
  sub: string
  role: 'admin' | 'customer'
  sid: string
  iat: number
  exp: number
  iss: 'kopkar-store'
  aud: 'kopkar-admin' | 'kopkar-customer'
}

function getSecret() {
  const secret = process.env.KOPKAR_JWT_SECRET
  if (!secret || secret.length < 64) {
    throw new Error('KOPKAR_JWT_SECRET wajib diatur minimal 64 karakter acak.')
  }
  return Buffer.from(secret, 'utf8')
}

function encode(value: unknown) {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

function signature(input: string) {
  return createHmac('sha256', getSecret()).update(input).digest()
}

export function signAppJwt(claims: AppJwtClaims) {
  const header = encode({ alg: 'HS256', typ: 'JWT' })
  const payload = encode(claims)
  const input = header + '.' + payload
  return input + '.' + signature(input).toString('base64url')
}

export function verifyAppJwt(
  token: string,
  audience: AppJwtClaims['aud']
): AppJwtClaims | null {
  try {
    if (typeof token !== 'string' || token.length > 4096) return null
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const [encodedHeader, encodedPayload, encodedSignature] = parts
    const header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString('utf8'))
    if (header?.alg !== 'HS256' || header?.typ !== 'JWT') return null
    const expected = signature(encodedHeader + '.' + encodedPayload)
    const actual = Buffer.from(encodedSignature, 'base64url')
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null
    const claims = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as AppJwtClaims
    const now = Math.floor(Date.now() / 1000)
    if (
      claims.iss !== 'kopkar-store' ||
      claims.aud !== audience ||
      !['admin', 'customer'].includes(claims.role) ||
      typeof claims.sub !== 'string' ||
      typeof claims.sid !== 'string' ||
      !claims.sub ||
      !claims.sid ||
      !Number.isInteger(claims.iat) ||
      !Number.isInteger(claims.exp) ||
      claims.iat > now + 60 ||
      claims.exp <= now ||
      claims.exp <= claims.iat
    ) return null
    return claims
  } catch {
    return null
  }
}
