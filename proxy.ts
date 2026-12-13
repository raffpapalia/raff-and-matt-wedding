import { NextResponse, type NextRequest } from 'next/server';
import { ADMIN_COOKIE_NAME, verifyAdminSession } from '@/lib/adminSession';

// Site-wide gate for /admin. Pages and API routes also check the session
// themselves; this makes sure a page that forgets to (as the household edit page
// once did) can't render admin data to someone who isn't signed in.
//
// Open without a session:
//   /admin            — the sign-in screen (it shows the dashboard once signed in)
//   /admin/api/login  — sign-in form post
//   /admin/logout     — sign-out
const PUBLIC_ADMIN_PATHS = new Set(['/admin', '/admin/api/login', '/admin/logout']);

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // Normalise a trailing slash so "/admin/" is treated like "/admin".
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;

  if (PUBLIC_ADMIN_PATHS.has(path)) return NextResponse.next();

  if (verifyAdminSession(request.cookies.get(ADMIN_COOKIE_NAME)?.value)) {
    return NextResponse.next();
  }

  if (path.startsWith('/admin/api/')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return NextResponse.redirect(new URL('/admin', request.url));
}

export const config = {
  matcher: ['/admin', '/admin/:path*'],
};
