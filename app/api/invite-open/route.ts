import { NextRequest, NextResponse } from 'next/server';
import { supabaseServer, getCurrentPhase } from '@/lib/supabase';
import { ADMIN_COOKIE_NAME, verifyAdminSession } from '@/lib/adminSession';
import { LIMITS, withinRateLimit } from '@/lib/rateLimit';

// Counts one invite open. Called by OpenTracker on /invite/[slug] once the page
// has been on screen for a couple of seconds in a real browser, so link checkers
// and message previews (which load the page but don't run it) aren't counted.
//
// Always answers 204, whether or not anything was counted, so it can't be used
// to test which invite codes exist.

const done = () => new NextResponse(null, { status: 204 });

export async function POST(request: NextRequest) {
  // Matt & Raff viewing a guest's real link while signed in to admin.
  if (verifyAdminSession(request.cookies.get(ADMIN_COOKIE_NAME)?.value)) return done();
  if (!(await withinRateLimit(request, LIMITS.inviteOpen))) return done();

  let slug = '';
  try {
    const body: unknown = await request.json();
    if (typeof body === 'object' && body !== null && 'slug' in body && typeof body.slug === 'string') {
      slug = body.slug.trim();
    }
  } catch {
    return done();
  }
  if (!slug || slug.length > 100) return done();

  try {
    const [{ data: household }, { data: phase }] = await Promise.all([
      supabaseServer.from('households').select('id').eq('slug', slug).maybeSingle(),
      getCurrentPhase(),
    ]);
    if (!household || !phase?.current_phase) return done();

    const { error } = await supabaseServer.rpc('record_invite_open', {
      p_household_id: household.id,
      p_phase: phase.current_phase,
    });
    if (error) console.error('[invite-open] Failed to record open:', error.message);
  } catch (err) {
    console.error('[invite-open] Failed to record open:', err);
  }
  return done();
}
