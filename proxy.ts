import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'

export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const pathname = request.nextUrl.pathname

  // Admin routes require Supabase Auth, admin role, and the server-issued app-session cookie.
  if (pathname.startsWith('/admin')) {
    const hasAdminSessionCookie = Boolean(request.cookies.get('admin_session')?.value);
    const { data: { user } } = await supabase.auth.getUser()

    if (pathname === '/admin/login') {
      if (user) {
        const { data: userData } = await supabase
          .from('users')
          .select('role')
          .eq('id', user.id)
          .single()

        if (userData?.role === 'admin' && hasAdminSessionCookie) {
          return NextResponse.redirect(new URL('/admin', request.url))
        }
      }
      return supabaseResponse
    }

    if (!user || !hasAdminSessionCookie) {
      return NextResponse.redirect(new URL('/admin/login', request.url))
    }

    const { data: userData } = await supabase
      .from('users')
      .select('role')
      .eq('id', user.id)
      .single()

    if (userData?.role !== 'admin') {
      return NextResponse.redirect(new URL('/', request.url))
    }
  }

  // Cookie presence is only a routing hint. Every customer server action
  // validates the token against the database and enforces idle/absolute expiry.
  const protectedCustomerRoutes = ['/keranjang', '/checkout', '/pesanan', '/profil']
  const isProtectedCustomerRoute = protectedCustomerRoutes.some(route =>
    pathname.startsWith(route)
  )
  const customerToken = request.cookies.get('customer_session')?.value

  if (isProtectedCustomerRoute && !customerToken) {
    return NextResponse.redirect(new URL('/login', request.url))
  }

  if (pathname === '/login') {
    // Do not redirect based on cookie presence alone: it may be expired,
    // idle-timed-out, or revoked by a login from another device.
    const { data: { user } } = await supabase.auth.getUser()
    if (user) {
      const { data: userData } = await supabase
        .from('users')
        .select('role')
        .eq('id', user.id)
        .single()

      if (userData?.role === 'admin') {
        return NextResponse.redirect(new URL('/admin', request.url))
      }
    }
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
