import { NextResponse, type NextRequest } from 'next/server'
import { verifyAppJwt } from '@/lib/auth/jwt'

const CUSTOMER_PROTECTED_ROUTES = ['/keranjang', '/checkout', '/pesanan', '/profil']

export function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname
  const adminToken = request.cookies.get('admin_session')?.value
  const customerToken = request.cookies.get('customer_session')?.value
  const adminClaims = verifyAppJwt(adminToken, 'admin')
  const customerClaims = verifyAppJwt(customerToken, 'customer')

  if (pathname === '/admin/login') {
    if (adminClaims) return NextResponse.redirect(new URL('/admin', request.url))
    const response = NextResponse.next()
    if (adminToken) response.cookies.delete('admin_session')
    return response
  }

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    if (!adminClaims) {
      const response = NextResponse.redirect(new URL('/admin/login', request.url))
      if (adminToken) response.cookies.delete('admin_session')
      return response
    }
  }

  const isProtectedCustomerRoute = CUSTOMER_PROTECTED_ROUTES.some((route) =>
    pathname === route || pathname.startsWith(`${route}/`)
  )
  if (isProtectedCustomerRoute && !customerClaims) {
    const response = NextResponse.redirect(new URL('/login', request.url))
    if (customerToken) response.cookies.delete('customer_session')
    return response
  }

  if (pathname === '/login' && adminClaims) {
    return NextResponse.redirect(new URL('/admin', request.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
