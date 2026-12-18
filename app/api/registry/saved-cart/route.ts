import { NextRequest, NextResponse } from 'next/server';
import { LIMITS, withinRateLimit } from '@/lib/rateLimit';
import { getHouseholdBySlug } from '@/lib/registry/orders';
import { supersedeUnfinishedCarts } from '@/lib/registry/unfinished';

// Called by the registry page when a guest empties a cart that was refilled
// from an unfinished card checkout, so it doesn't come back on their next
// visit. The order stays in the admin log as "Not completed".

export async function POST(request: NextRequest) {
  if (!(await withinRateLimit(request, LIMITS.registryOrder))) {
    return NextResponse.json({ message: 'Too many attempts. Please wait a few minutes and try again.' }, { status: 429 });
  }

  let slug: unknown;
  try {
    ({ slug } = await request.json());
  } catch {
    return NextResponse.json({ message: 'Invalid request body' }, { status: 400 });
  }
  if (typeof slug !== 'string' || !slug) {
    return NextResponse.json({ message: 'Missing slug' }, { status: 400 });
  }

  const household = await getHouseholdBySlug(slug);
  if (!household) {
    return NextResponse.json({ message: 'We could not find your invitation.' }, { status: 404 });
  }

  await supersedeUnfinishedCarts(household.id);
  return NextResponse.json({ ok: true });
}
