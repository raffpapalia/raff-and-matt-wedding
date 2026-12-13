import { NextResponse } from 'next/server';
import { LIMITS, withinRateLimit } from '@/lib/rateLimit';
import { supabaseServer } from '@/lib/supabase';
import { matchHouseholdName, matchesNamePrefix, normHousehold, significantTokens } from '@/lib/nameMatch';
import { householdRef } from '@/lib/registry/beneficiaryRef';

// Typeahead for "who's this gift from?" — lets a guest attribute a gift to
// another invited guest (e.g. paying on behalf of their parents). Guests search
// by first or last name, since "household" means nothing to them; the gift is
// still recorded against that guest's household, so the result carries the
// household's ref.
//
// This is an UNAUTHENTICATED endpoint on a public page, so it is deliberately
// narrow: it returns only { ref, name }, never slugs, contact details, RSVP
// status or anything else, and only when the caller already typed a plausible
// name. Reusing lib/nameMatch keeps the fuzziness identical to the admin
// duplicate check.
//
// `ref` is an opaque HMAC rather than the household id — see the reasoning in
// lib/registry/beneficiaryRef.ts.

// Below this, a query is too broad to be a real name lookup and would just
// enumerate the guest list two letters at a time.
const MIN_QUERY_LENGTH = 2;
const MAX_RESULTS = 8;

export async function GET(request: Request) {
  if (!(await withinRateLimit(request, LIMITS.registrySearch))) {
    return NextResponse.json({ matches: [] }, { status: 429 });
  }
  const { searchParams } = new URL(request.url);
  const q = searchParams.get('q')?.trim() ?? '';

  if (q.length < MIN_QUERY_LENGTH) {
    return NextResponse.json({ matches: [] });
  }

  const { data, error } = await supabaseServer.from('guests').select('first_name, last_name, household_id');
  if (error) {
    console.error('[registry:guest-search] query failed', error);
    return NextResponse.json({ message: 'Search failed' }, { status: 500 });
  }

  const target = normHousehold(q);
  if (!target) return NextResponse.json({ matches: [] });
  const targetTokens = new Set(significantTokens(target));

  // Prefix matching carries the typeahead while the guest is still typing
  // ("mar" finds Maria, "pap" finds Papalia); matchHouseholdName then adds the
  // fuzzy/typo-tolerant hits once there's enough of a name to compare.
  const seen = new Set<string>();
  const matches: { householdId: string; name: string; exact: boolean }[] = [];
  for (const row of data ?? []) {
    if (!row.household_id) continue;
    const name = [row.first_name, row.last_name].map(s => (s ?? '').trim()).filter(Boolean).join(' ');
    if (!name) continue;
    const key = `${row.household_id}:${name.toLowerCase()}`;
    if (seen.has(key)) continue;

    const match = matchHouseholdName(name, target, targetTokens);
    if (match || matchesNamePrefix(name, target)) {
      seen.add(key);
      matches.push({ householdId: row.household_id, name, exact: match?.exact ?? false });
    }
  }

  matches.sort((a, b) => Number(b.exact) - Number(a.exact) || a.name.localeCompare(b.name));

  return NextResponse.json({
    matches: matches.slice(0, MAX_RESULTS).map(({ householdId, name }) => ({ ref: householdRef(householdId), name })),
  });
}
