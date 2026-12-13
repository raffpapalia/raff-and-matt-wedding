import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ADMIN_COOKIE_NAME, verifyAdminSession } from './adminSession';

// Token signing/verification lives in ./adminSession (no Next.js request APIs, so
// proxy.ts can use it too). Re-exported here so existing imports keep working.
export {
  ADMIN_COOKIE_MAX_AGE,
  ADMIN_COOKIE_NAME,
  createAdminSession,
  safeEqual,
  verifyAdminSession,
} from './adminSession';

export async function getAdminCookieValue() {
  return (await cookies()).get(ADMIN_COOKIE_NAME)?.value;
}

export async function isAdminAuthenticated() {
  return verifyAdminSession(await getAdminCookieValue());
}

export async function requireAdminAuth() {
  if (!(await isAdminAuthenticated())) {
    redirect('/admin');
  }
}

export function getSiteBaseUrl() {
  return process.env.NEXT_PUBLIC_SITE_URL || 'your-domain.com';
}
