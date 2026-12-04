import { createHash } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { verifyAppJwt } from '@/lib/auth/jwt'

const ADMIN_IDLE_TIMEOUT_MS = 15 * 60 * 1000

function hashAdminToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname
  const isAdminRoute = pathname.startsWith('/admin')
  const isCustomerProtectedRoute = ['/keranjang', '/checkout', '/pesanan', '/profil']
    .some(route => pathname.startsWith(route))

  let validAdmin = false
  let adminCheckFailed = false
  const adminToken = request.cookies.get('admin_session')?.value

  if (isAdminRoute || pathname === '/login') {
    const claims = adminToken ? verifyAppJwt(adminToken, 'kopkar-admin') : null
    if (claims?.role === 'admin') {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
      if (!url || !serviceKey) {
        adminCheckFailed = true
      } else {
        const db = createSupabaseClient(url, serviceKey, {
          auth: { autoRefreshToken: false, persistSession: false },
        })
        const [{ data: admin, error: adminError }, { data: session, error: sessionError }] = await Promise.all([
          db.from('users').select('id').eq('id', claims.sub).eq('role', 'admin').maybeSingle(),
          db.from('admin_sessions').select('auth_session_id,token_hash,last_activity,expires_at')
            .eq('user_id', claims.sub).eq('token_hash', hashAdminToken(adminToken!)).maybeSingle(),
        ])
        if (adminError || sessionError) {
          console.error('Proxy gagal memverifikasi sesi JWT admin:', adminError || sessionError)
          adminCheckFailed = true
        } else if (admin && session && session.auth_session_id === claims.sid) {
          const now = Date.now()
          const lastActivity = new Date(session.last_activity).getTime()
          const expiresAt = new Date(session.expires_at).getTime()
          validAdmin = Number.isFinite(lastActivity) &&
            Number.isFinite(expiresAt) &&
            lastActivity > now - ADMIN_IDLE_TIMEOUT_MS &&
            expiresAt > now
        }
      }
    }
  }

  if (isAdminRoute) {
    if (pathname === '/admin/login') {
      if (validAdmin) return NextResponse.redirect(new URL('/admin', request.url))
      const response = NextResponse.next()
      if (!adminCheckFailed && adminToken) response.cookies.delete('admin_session')
      return response
    }

    if (adminCheckFailed) return NextResponse.next()
    if (!validAdmin) {
      const response = NextResponse.redirect(new URL('/admin/login', request.url))
      response.cookies.delete('admin_session')
      return response
    }
  }

  if (isCustomerProtectedRoute) {
    const customerToken = request.cookies.get('customer_session')?.value
    const customerClaims = customerToken ? verifyAppJwt(customerToken, 'kopkar-customer') : null
    const legacyCustomerToken = Boolean(customerToken && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(customerToken))
    if (!customerClaims && !legacyCustomerToken) {
      return NextResponse.redirect(new URL('/login', request.url))
    }
  }

  if (pathname === '/login' && validAdmin) {
    return NextResponse.redirect(new URL('/admin', request.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
