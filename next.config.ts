import type { NextConfig } from "next";

// Security headers on every response (security step 4). Vercel already sends
// Strict-Transport-Security.
//
// The Content-Security-Policy is deliberately structural only: it stops the site
// being framed by other sites, plugins (object/embed), <base> hijacking and forms
// posting off-site, and upgrades any stray http:// requests. It does not restrict
// scripts, styles or images, since the site relies on inline styles and Next's
// inline scripts, and a script policy would need per-request nonces.
const securityHeaders = [
  {
    key: 'Content-Security-Policy',
    value: [
      "frame-ancestors 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "form-action 'self'",
      'upgrade-insecure-requests',
    ].join('; '),
  },
  // Older browsers that don't support frame-ancestors.
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), browsing-topics=()' },
];

const nextConfig: NextConfig = {
  allowedDevOrigins: ['192.168.1.85'],
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
