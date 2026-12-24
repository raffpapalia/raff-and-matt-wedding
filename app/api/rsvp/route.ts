import { supabaseServer, getCurrentPhase, getSettings, type PhaseName } from '@/lib/supabase';
import { NextRequest, NextResponse, after } from 'next/server';
import { sendHouseholdEmail, type EmailTemplate } from '@/lib/email/sendEmail';
import { sendHouseholdSms, type SmsTemplate } from '@/lib/sms/sendSms';
import { LIMITS, withinRateLimit } from '@/lib/rateLimit';
import { sendPushToAdmins } from '@/lib/push/sendPush';

// Guest RSVP endpoint (public, called by the RSVP form on /invite/[slug]).
//
// It trusts nothing in the request (security step 3, migration 037):
// - The household comes from the invite code (`slug`) the form sends, never from
//   an id in the body. Every guest id must belong to that household.
// - Every invited guest must be answered Yes or No. Invited guests are never
//   deleted; only plus-ones the household added themselves (is_plus_one) can be.
// - The plus-one allowance, the RSVP deadline, answer types and lengths are
//   enforced here, not just in the form.
// - Confirmation emails/SMS are capped at MAX_MESSAGE_SENDS_PER_DAY per household.
// - Error replies are plain guest-facing messages, with no database details.

const MAX_MESSAGE_SENDS_PER_DAY = 10;
const MESSAGE_MAX_WORDS = 3000;
const MESSAGE_MAX_CHARS = 30000; // backstop for text with few spaces
const SHORT_TEXT_MAX_CHARS = 500;
const NAME_MAX_CHARS = 80;
const DIETARY_OTHER_MAX_CHARS = 200;

type RsvpStatus = 'attending' | 'declined';

class RsvpError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const asString = (v: unknown) => (typeof v === 'string' ? v : '');
const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

function parseStatus(v: unknown): RsvpStatus {
  if (v === 'attending' || v === 'declined') return v;
  throw new RsvpError('Please choose Yes or No for everyone before sending.');
}

// Dietary values are short slugs ("vegetarian", "gluten_free", "other", …). The
// options are editable in admin and admins can set others, so check the shape
// rather than a fixed list.
function parseDietary(requirement: unknown, other: unknown) {
  const value = asString(requirement) || 'none';
  if (!/^[a-z0-9_]{1,40}$/.test(value)) throw new RsvpError('Please choose a dietary option from the list.');
  const otherText = asString(other).trim();
  if (otherText.length > DIETARY_OTHER_MAX_CHARS) {
    throw new RsvpError(`Please keep dietary details under ${DIETARY_OTHER_MAX_CHARS} characters.`);
  }
  return { dietary_requirement: value, dietary_other: value === 'other' && otherText ? otherText : null };
}

function melbourneToday(): string {
  // en-CA formats as YYYY-MM-DD, matching settings.rsvp_cutoff_date.
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(new Date());
}

// Checks one custom-question answer against its question. Returns the cleaned
// answer, or null to skip it (blank).
function validateAnswer(
  question: { question_type: string; options: string[] | null },
  raw: string
): string | null {
  const text = raw.trim();
  if (!text) return null;
  switch (question.question_type) {
    case 'textarea':
      if (text.length > MESSAGE_MAX_CHARS || wordCount(text) > MESSAGE_MAX_WORDS) {
        throw new RsvpError(`Please keep your message under ${MESSAGE_MAX_WORDS.toLocaleString('en-AU')} words.`);
      }
      return text;
    case 'yes_no':
      if (text !== 'yes' && text !== 'no') throw new RsvpError('Please answer Yes or No.');
      return text;
    case 'dropdown':
      if (!(question.options ?? []).includes(text)) throw new RsvpError('Please choose one of the options listed.');
      return text;
    case 'song': {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new RsvpError('Please enter an artist and song title.');
      }
      if (!isRecord(parsed)) throw new RsvpError('Please enter an artist and song title.');
      const artist = asString(parsed.artist).trim().slice(0, 200);
      const song = asString(parsed.song).trim().slice(0, 200);
      if (!artist && !song) return null;
      return JSON.stringify({ artist, song });
    }
    default:
      if (text.length > SHORT_TEXT_MAX_CHARS) {
        throw new RsvpError(`Please keep answers under ${SHORT_TEXT_MAX_CHARS} characters.`);
      }
      return text;
  }
}

// First RSVP: each guest gets the message for their own answer, so a split
// household is handled per person — "attending" guests get rsvp_confirmation
// ("You're coming!"), "declined" guests get rsvp_declined. Re-submissions send
// the neutral rsvp_updated to everyone eligible, whatever they answered.
// Reuses the per-guest preference logic the "Both" send button uses: each engine
// sends to guests with that contact on file and that channel's toggle on.
async function sendRsvpConfirmationToHousehold(householdId: string, isFirstSubmission: boolean) {
  const { data: phaseRow } = await getCurrentPhase();
  const phase = (phaseRow?.current_phase as PhaseName | undefined) ?? 'invitation';

  // Only send on channels where that template is switched on (Templates page), so
  // turning one off means "don't send", not a failed send in the comms log.
  const send = async (templateKey: EmailTemplate & SmsTemplate, guestIds?: string[]) => {
    const { data: active } = await supabaseServer
      .from('email_templates')
      .select('channel')
      .eq('key', templateKey)
      .eq('is_active', true);
    const channels = new Set((active ?? []).map((row) => row.channel));
    await Promise.all([
      channels.has('email')
        ? sendHouseholdEmail(householdId, templateKey, phase, 'all', undefined, undefined, guestIds)
        : null,
      channels.has('sms') ? sendHouseholdSms(householdId, templateKey, phase, 'all', undefined, guestIds) : null,
    ]);
  };

  if (!isFirstSubmission) {
    await send('rsvp_updated');
    return;
  }

  const { data: savedGuests } = await supabaseServer
    .from('guests')
    .select('id, rsvp_status')
    .eq('household_id', householdId);

  const attendingIds = (savedGuests ?? []).filter((g) => g.rsvp_status === 'attending').map((g) => g.id);
  const declinedIds = (savedGuests ?? []).filter((g) => g.rsvp_status === 'declined').map((g) => g.id);

  await Promise.all([
    attendingIds.length > 0 ? send('rsvp_confirmation', attendingIds) : null,
    declinedIds.length > 0 ? send('rsvp_declined', declinedIds) : null,
  ]);
}

// Push to Matt & Raff's phones (the admin PWA) whenever a household RSVPs,
// e.g. "New RSVP — The Smiths: 2 coming, 1 not coming".
async function notifyAdminsOfRsvp(householdId: string, householdName: string, isFirstSubmission: boolean) {
  const { data: guests } = await supabaseServer
    .from('guests')
    .select('rsvp_status')
    .eq('household_id', householdId);
  const coming = (guests ?? []).filter((g) => g.rsvp_status === 'attending').length;
  const notComing = (guests ?? []).filter((g) => g.rsvp_status === 'declined').length;
  const parts = [
    coming > 0 ? `${coming} coming` : null,
    notComing > 0 ? `${notComing} not coming` : null,
  ].filter(Boolean);
  await sendPushToAdmins({
    title: isFirstSubmission ? 'New RSVP' : 'RSVP updated',
    body: `${householdName}: ${parts.join(', ') || 'no answers'}`,
    url: '/admin/rsvps',
  });
}

export async function POST(request: NextRequest) {
  if (!(await withinRateLimit(request, LIMITS.rsvp))) {
    return NextResponse.json(
      { error: 'Too many attempts. Please wait a few minutes and try again.' },
      { status: 429 }
    );
  }
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new RsvpError('Something went wrong sending your RSVP. Please try again.');
    }
    if (!isRecord(body)) throw new RsvpError('Something went wrong sending your RSVP. Please try again.');

    // ── Household, from the invite code ──
    const slug = asString(body.slug).trim();
    if (!slug || slug.length > 100) {
      throw new RsvpError('We couldn’t find your invitation. Please reopen it from your message.', 404);
    }
    const { data: household } = await supabaseServer
      .from('households')
      .select('id, name, plus_one_allowance')
      .eq('slug', slug)
      .maybeSingle();
    if (!household) {
      throw new RsvpError('This invitation link has changed. Please reopen it from your message and try again.', 404);
    }

    // ── Deadline (end of the cutoff day, Melbourne time) ──
    const settings = await getSettings();
    if (settings.rsvp_cutoff_date && melbourneToday() > settings.rsvp_cutoff_date) {
      throw new RsvpError('RSVPs are now closed. Please contact Matt & Raff directly.', 403);
    }

    const { data: householdGuests, error: guestsError } = await supabaseServer
      .from('guests')
      .select('id, is_plus_one, rsvp_status')
      .eq('household_id', household.id);
    if (guestsError || !householdGuests) throw new Error(`load guests: ${guestsError?.message}`);
    const guestById = new Map(householdGuests.map((g) => [g.id, g]));

    // ── Responses: one per guest, all from this household ──
    const rawResponses = Array.isArray(body.responses) ? body.responses : [];
    if (rawResponses.length === 0 || rawResponses.length > 50) {
      throw new RsvpError('Something went wrong sending your RSVP. Please try again.');
    }
    const seen = new Set<string>();
    const responses = rawResponses.map((r) => {
      if (!isRecord(r)) throw new RsvpError('Something went wrong sending your RSVP. Please try again.');
      const guestId = asString(r.guest_id);
      if (!guestById.has(guestId) || seen.has(guestId)) {
        throw new RsvpError('Your invitation has changed since you opened it. Please reload the page and try again.');
      }
      seen.add(guestId);
      return {
        guest_id: guestId,
        rsvp_status: parseStatus(r.rsvp_status),
        ...parseDietary(r.dietary_requirement, r.dietary_other),
      };
    });
    const missingInvited = householdGuests.some((g) => !g.is_plus_one && !seen.has(g.id));
    if (missingInvited) {
      throw new RsvpError('Your invitation has changed since you opened it. Please reload the page and try again.');
    }

    // ── New plus-ones, within the allowance ──
    const rawPlusOnes = Array.isArray(body.plus_ones) ? body.plus_ones : [];
    if (rawPlusOnes.length > 10) throw new RsvpError('Too many additional guests.');
    const newPlusOnes = rawPlusOnes
      .filter((p): p is Record<string, unknown> => isRecord(p) && asString(p.first_name).trim().length > 0)
      .map((p) => {
        const first = asString(p.first_name).trim();
        const last = asString(p.last_name).trim();
        if (first.length > NAME_MAX_CHARS || last.length > NAME_MAX_CHARS) {
          throw new RsvpError(`Please keep names under ${NAME_MAX_CHARS} characters.`);
        }
        return {
          household_id: household.id,
          first_name: first,
          last_name: last,
          rsvp_status: parseStatus(p.rsvp_status),
          ...parseDietary(p.dietary_requirement, p.dietary_other),
          is_child: false,
          is_plus_one: true,
        };
      });
    const keptPlusOnes = householdGuests.filter((g) => g.is_plus_one && seen.has(g.id)).length;
    const allowance = household.plus_one_allowance ?? 0;
    if (keptPlusOnes + newPlusOnes.length > allowance) {
      throw new RsvpError(
        allowance === 0
          ? 'This invitation doesn’t include additional guests.'
          : `This invitation includes up to ${allowance} additional guest${allowance === 1 ? '' : 's'}.`
      );
    }

    // ── Custom answers: only for active questions, checked by type ──
    const rawAnswers = Array.isArray(body.custom_answers) ? body.custom_answers : [];
    if (rawAnswers.length > 50) throw new RsvpError('Something went wrong sending your RSVP. Please try again.');
    const { data: questions } = await supabaseServer
      .from('custom_questions')
      .select('id, question_type, options')
      .eq('is_active', true);
    const questionById = new Map((questions ?? []).map((q) => [q.id, q]));
    const answers: Array<{ question_id: string; answer_text: string }> = [];
    for (const a of rawAnswers) {
      if (!isRecord(a)) continue;
      const question = questionById.get(asString(a.question_id));
      if (!question) continue; // deactivated since the page loaded: ignore
      const cleaned = validateAnswer(question, asString(a.answer_text));
      if (cleaned) answers.push({ question_id: question.id, answer_text: cleaned });
    }

    // Everything checked. Snapshot first-vs-repeat before writing: a first RSVP is
    // one where nobody in the household has answered yet.
    const isFirstSubmission = !householdGuests.some(
      (g) => g.rsvp_status === 'attending' || g.rsvp_status === 'declined'
    );

    // ── Writes ──
    for (const r of responses) {
      const { error } = await supabaseServer
        .from('guests')
        .update({
          rsvp_status: r.rsvp_status,
          dietary_requirement: r.dietary_requirement,
          dietary_other: r.dietary_other,
        })
        .eq('id', r.guest_id)
        .eq('household_id', household.id);
      if (error) throw new Error(`update guest: ${error.message}`);
    }

    // Plus-ones the household previously added but left out this time are removed.
    // Invited guests are never touched here.
    const droppedPlusOneIds = householdGuests.filter((g) => g.is_plus_one && !seen.has(g.id)).map((g) => g.id);
    if (droppedPlusOneIds.length > 0) {
      const { error } = await supabaseServer
        .from('guests')
        .delete()
        .eq('household_id', household.id)
        .eq('is_plus_one', true)
        .in('id', droppedPlusOneIds);
      if (error) throw new Error(`remove plus-ones: ${error.message}`);
    }

    if (newPlusOnes.length > 0) {
      const { error } = await supabaseServer.from('guests').insert(newPlusOnes);
      if (error) throw new Error(`add plus-ones: ${error.message}`);
    }

    // Answers belong to the household as a whole; stored against the first
    // attending guest (or the first guest). Each submission replaces them, since
    // the form always sends its full current state: answers cleared or hidden
    // (e.g. after changing to "No") don't linger from an earlier reply.
    const { error: deleteError } = await supabaseServer
      .from('custom_answers')
      .delete()
      .in('guest_id', householdGuests.map((g) => g.id));
    if (deleteError) throw new Error(`replace answers: ${deleteError.message}`);
    if (answers.length > 0) {
      const attributionGuestId =
        responses.find((r) => r.rsvp_status === 'attending')?.guest_id ?? responses[0].guest_id;
      const { error: insertError } = await supabaseServer
        .from('custom_answers')
        .insert(answers.map((a) => ({ ...a, guest_id: attributionGuestId })));
      if (insertError) throw new Error(`save answers: ${insertError.message}`);
    }

    // ── Confirmation messages, capped per household per day ──
    // Runs after the response has gone back (after()), so the guest sees "You're
    // on the list" straight away instead of waiting ~10s for email + SMS. Only
    // reached once the save has fully succeeded; failures are logged, never shown.
    const householdId = household.id;
    // Admin push isn't subject to the guest message cap, and runs separately so a
    // failed confirmation send can't stop it (or the other way round).
    after(async () => {
      try {
        await notifyAdminsOfRsvp(householdId, household.name ?? 'A household', isFirstSubmission);
      } catch (err) {
        console.error('[RSVP API] Push notification failed:', err);
      }
    });
    after(async () => {
      try {
        const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        const { count: sentToday } = await supabaseServer
          .from('rsvp_submissions')
          .select('id', { count: 'exact', head: true })
          .eq('household_id', householdId)
          .eq('messages_sent', true)
          .gte('submitted_at', since);
        const withinCap = (sentToday ?? 0) < MAX_MESSAGE_SENDS_PER_DAY;

        const { data: submission } = await supabaseServer
          .from('rsvp_submissions')
          .insert({ household_id: householdId, is_first_submission: isFirstSubmission, messages_sent: withinCap })
          .select('id')
          .single();

        if (withinCap) {
          await sendRsvpConfirmationToHousehold(householdId, isFirstSubmission);
        } else {
          console.warn('[RSVP API] Daily message cap reached; saved without sending', {
            household: householdId,
            submission: submission?.id,
          });
        }
      } catch (err) {
        console.error('[RSVP API] Confirmation send failed:', err);
      }
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof RsvpError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('[RSVP API] Unexpected error:', error instanceof Error ? error.message : String(error));
    return NextResponse.json(
      { error: 'Something went wrong saving your RSVP. Please try again in a moment.' },
      { status: 500 }
    );
  }
}
