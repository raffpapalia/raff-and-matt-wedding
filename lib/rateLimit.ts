import 'server-only';
import { createHash } from 'crypto';
import { supabaseServer } from '@/lib/supabase';

// Per-visitor rate limits for public endpoints, counted in Postgres
// (rate_limit_hit(), migration 038) so they hold across serverless instances.
// The visitor is identified by a hash of their IP; the IP itself is never stored.

export type RateLimit = { bucket: string; max: number; windowSeconds: number };

export const LIMITS = {
  // Password guessing on the admin sign-in.
  adminLogin: { bucket: 'admin-login', max: 10, windowSeconds: 15 * 60 },
  // A household (or a few on the same wifi) won't get near this.
  rsvp: { bucket: 'rsvp', max: 30, windowSeconds: 10 * 60 },
  // "Find my invitation": each call can send an email.
  lookup: { bucket: 'lookup', max: 5, windowSeconds: 15 * 60 },
  // Invite page "this was opened" pings (one per device per 30 min normally).
  inviteOpen: { bucket: 'invite-open', max: 30, windowSeconds: 10 * 60 },
  // Registry gift orders (card checkout or bank transfer).
  registryOrder: { bucket: 'registry-order', max: 10, windowSeconds: 10 * 60 },
  // Registry "who's giving" household search, typed as you go.
  registrySearch: { bucket: 'registry-search', max: 60, windowSeconds: 10 * 60 },
} satisfies Record<string, RateLimit>;

function clientIp(request: Request): string {
  // On Vercel, x-forwarded-for is set by the platform; its first entry is the client.
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || request.headers.get('x-real-ip')?.trim() || 'unknown';
}

function visitorKey(request: Request, bucket: string): string {
  const hash = createHash('sha256').update(`wedding-rl:${clientIp(request)}`).digest('hex').slice(0, 24);
  return `${bucket}:${hash}`;
}

// True if the request is within the limit (and counts it). Fails open: if the
// check itself errors, guests are never locked out because of it.
export async function withinRateLimit(request: Request, limit: RateLimit): Promise<boolean> {
  try {
    const { data, error } = await supabaseServer.rpc('rate_limit_hit', {
      p_key: visitorKey(request, limit.bucket),
      p_window_seconds: limit.windowSeconds,
      p_max: limit.max,
    });
    if (error) {
      console.error('[rateLimit] check failed, allowing request', error.message);
      return true;
    }
    return data !== false;
  } catch (err) {
    console.error('[rateLimit] check threw, allowing request', err);
    return true;
  }
}
