import { createHash } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'

const ADMIN_IDLE_TIMEOUT_MS = 15 * 60 * 1000

function hashAdminToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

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

  if (pathname.startsWith('/admin')) {
    const token = request.cookies.get('admin_session')?.value
    const { data: { user: authUser }, error: authError } = await supabase.auth.getUser()

    // A missing Supabase Auth session is expected for visitors and customers.
    // Other auth errors may be transient; do not treat them as proof of logout.
    if (authError && authError.name !== 'AuthSessionMissingError') {
      console.error('Proxy gagal memverifikasi autentikasi admin:', authError)
      return supabaseResponse
    }

    const user = authError?.name === 'AuthSessionMissingError' ? null : authUser

    let isValidAdminSession = false
    let isAdmin = false

    if (user) {
      const { data: userData } = await supabase
        .from('users')
        .select('role')
        .eq('id', user.id)
        .maybeSingle()

      isAdmin = userData?.role === 'admin'

      if (isAdmin && token && /^[a-f0-9]{64}$/.test(token)) {
        const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
        const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

        if (supabaseUrl && serviceRoleKey) {
          const adminClient = createSupabaseClient(supabaseUrl, serviceRoleKey, {
            auth: { autoRefreshToken: false, persistSession: false },
          })

          const { data: session, error } = await adminClient
            .from('admin_sessions')
            .select('last_activity, expires_at')
            .eq('user_id', user.id)
            .eq('token_hash', hashAdminToken(token))
            .maybeSingle()

          if (!error && session) {
            const now = Date.now()
            const lastActivity = new Date(session.last_activity).getTime()
            const expiresAt = new Date(session.expires_at).getTime()

            isValidAdminSession =
              Number.isFinite(lastActivity) &&
              Number.isFinite(expiresAt) &&
              lastActivity > now - ADMIN_IDLE_TIMEOUT_MS &&
              expiresAt > now
          }
        }
      }
    }

    if (pathname === '/admin/login') {
      if (isAdmin && isValidAdminSession) {
        return NextResponse.redirect(new URL('/admin', request.url))
      }

      // Remove cookie from an expired/replaced app session before a new login.
      if (token) supabaseResponse.cookies.delete('admin_session')
      return supabaseResponse
    }

    if (!user || !isAdmin) {
      return NextResponse.redirect(new URL(user ? '/' : '/admin/login', request.url))
    }

    if (!isValidAdminSession) {
      const response = NextResponse.redirect(new URL('/admin/login', request.url))
      response.cookies.delete('admin_session')
      return response
    }
  }

  const protectedCustomerRoutes = ['/keranjang', '/checkout', '/pesanan', '/profil']
  const isProtectedCustomerRoute = protectedCustomerRoutes.some(route =>
    pathname.startsWith(route)
  )
  const customerToken = request.cookies.get('customer_session')?.value

  if (isProtectedCustomerRoute && !customerToken) {
    return NextResponse.redirect(new URL('/login', request.url))
  }

  if (pathname === '/login') {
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
