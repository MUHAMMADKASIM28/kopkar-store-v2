import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'

export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  })

  // Inisialisasi Supabase Client untuk Admin
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const pathname = request.nextUrl.pathname

  // ==========================================
  // 1. LOGIKA UNTUK ADMIN (Supabase Auth)
  // ==========================================
  if (pathname.startsWith('/admin')) {
    // Ambil data user dari Supabase
    const { data: { user } } = await supabase.auth.getUser()

    // Proteksi Halaman Login Admin
    if (pathname === '/admin/login') {
      if (user) {
        // Cek apakah benar admin (query by ID lebih aman daripada email)
        const { data: userData } = await supabase
          .from('users')
          .select('role')
          .eq('id', user.id)
          .single()

        if (userData?.role === 'admin') {
          return NextResponse.redirect(new URL('/admin', request.url))
        }
      }
      return supabaseResponse
    }

    // Proteksi Halaman Admin Lainnya
    if (!user) {
      return NextResponse.redirect(new URL('/admin/login', request.url))
    }

    // Cek role admin
    const { data: userData } = await supabase
      .from('users')
      .select('role')
      .eq('id', user.id)
      .single()

    if (userData?.role !== 'admin') {
      // Jika user login tapi bukan admin, tendang ke beranda
      return NextResponse.redirect(new URL('/', request.url))
    }
  }

  // ==========================================
  // 2. LOGIKA UNTUK CUSTOMER (Custom Session)
  // ==========================================
  // Daftar halaman yang wajib login customer
  const protectedCustomerRoutes = ['/keranjang', '/checkout', '/pesanan', '/profil']
  
  // Cek apakah path saat ini termasuk halaman yang diproteksi
  const isProtectedCustomerRoute = protectedCustomerRoutes.some(route => 
    pathname.startsWith(route)
  )

  // Ambil token dari cookie custom kita
  const customerToken = request.cookies.get('customer_session')?.value

  // Jika mengakses halaman protected tapi belum login
  if (isProtectedCustomerRoute && !customerToken) {
    return NextResponse.redirect(new URL('/login', request.url))
  }

  // Proteksi Halaman Login Customer
  if (pathname === '/login') {
    // Jika sudah punya token session, tendang ke beranda
    if (customerToken) {
      return NextResponse.redirect(new URL('/', request.url))
    }
    // Cek juga jika ternyata dia adalah admin yang nyasar ke /login
    const { data: { user } } = await supabase.auth.getUser()
    if (user) {
      const { data: userData } = await supabase.from('users').select('role').eq('id', user.id).single()
      if (userData?.role === 'admin') {
        return NextResponse.redirect(new URL('/admin', request.url))
      }
    }
  }

  // Lanjutkan request jika tidak ada aturan yang dilanggar
  return supabaseResponse
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}