import { NextResponse, type NextRequest } from 'next/server'
import { verifyAppJwt } from '@/lib/auth/jwt'

export function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname
  const isAdminRoute = pathname.startsWith('/admin')
  const isCustomerProtectedRoute = ['/keranjang', '/checkout', '/pesanan', '/profil']
    .some(route => pathname.startsWith(route))

  const adminToken = request.cookies.get('admin_session')?.value
  const adminClaims = adminToken ? verifyAppJwt(adminToken, 'kopkar-admin') : null
  const validAdminToken = adminClaims?.role === 'admin'

  // This proxy performs a cheap signature gate only. The authoritative session,
  // revocation, idle-timeout and role checks run server-side through Prisma in
  // getAdminSession() before protected data/actions are returned.
  if (isAdminRoute) {
    if (pathname === '/admin/login') {
      if (validAdminToken) return NextResponse.redirect(new URL('/admin', request.url))
      const response = NextResponse.next()
      if (adminToken) response.cookies.delete('admin_session')
      return response
    }

    if (!validAdminToken) {
      const response = NextResponse.redirect(new URL('/admin/login', request.url))
      response.cookies.delete('admin_session')
      return response
    }
  }

  if (isCustomerProtectedRoute) {
    const customerToken = request.cookies.get('customer_session')?.value
    const customerClaims = customerToken ? verifyAppJwt(customerToken, 'kopkar-customer') : null
    const legacyCustomerToken = Boolean(customerToken &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(customerToken))
    if (!customerClaims && !legacyCustomerToken) {
      return NextResponse.redirect(new URL('/login', request.url))
    }
  }

  if (pathname === '/login' && validAdminToken) {
    return NextResponse.redirect(new URL('/admin', request.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
