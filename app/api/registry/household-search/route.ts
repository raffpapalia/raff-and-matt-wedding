import { NextResponse } from 'next/server';
import { LIMITS, withinRateLimit } from '@/lib/rateLimit';
import { supabaseServer } from '@/lib/supabase';
import { matchHouseholdName, matchesNamePrefix, normHousehold, significantTokens } from '@/lib/nameMatch';
import { householdRef } from '@/lib/registry/beneficiaryRef';

// Typeahead for "who's this gift from?" — lets a guest attribute a gift to
// another household on the list (e.g. paying on behalf of their parents).
//
// This is an UNAUTHENTICATED endpoint on a public page, so it is deliberately
// narrow: it returns only { ref, name }, never slugs, contact details, RSVP
// status or anything else on the household row, and only when the caller
// already typed a plausible name. Reusing matchHouseholdName from lib/nameMatch
// keeps the fuzziness identical to the admin duplicate check.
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

  const { data, error } = await supabaseServer.from('households').select('id, name');
  if (error) {
    console.error('[registry:household-search] query failed', error);
    return NextResponse.json({ message: 'Search failed' }, { status: 500 });
  }

  const target = normHousehold(q);
  if (!target) return NextResponse.json({ matches: [] });
  const targetTokens = new Set(significantTokens(target));

  // Prefix matching carries the typeahead while the guest is still typing;
  // matchHouseholdName then adds the fuzzy/typo-tolerant hits once there's
  // enough of a name to compare, so a misspelling still finds the household.
  const matches: { id: string; name: string; exact: boolean }[] = [];
  for (const row of data ?? []) {
    const match = matchHouseholdName(row.name, target, targetTokens);
    if (match) {
      matches.push({ id: row.id, name: row.name, exact: match.exact });
    } else if (matchesNamePrefix(row.name, target)) {
      matches.push({ id: row.id, name: row.name, exact: false });
    }
  }

  matches.sort((a, b) => Number(b.exact) - Number(a.exact) || a.name.localeCompare(b.name));

  return NextResponse.json({
    matches: matches.slice(0, MAX_RESULTS).map(({ id, name }) => ({ ref: householdRef(id), name })),
  });
}
