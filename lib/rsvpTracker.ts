import { supabaseServer, getSettings } from '@/lib/supabase';

// Data for the admin RSVP tracker (/admin/rsvps) and its CSV export.
//
// Everything is worked out per household, because that's how guests reply (one
// form per household) and how they're chased. Each household sits in exactly one
// stage of the invitation pipeline:
//
//   not_sent → sent → opened → replied
//
// "Invitation sent" means a template email or SMS went out successfully while the
// Invitation phase was live, *before* the household first replied. The cut-off
// matters because RSVP confirmations are logged under the Invitation phase too,
// and communications has no template column to tell them apart. Custom one-off
// messages don't count.

export type Stage = 'not_sent' | 'sent' | 'opened' | 'replied';
export type InviteStatus = 'sent' | 'failed' | 'not_sent';
export type Channel = 'email' | 'sms';

// The household used for testing the RSVP flow. Left out of every number on the
// tracker and of the export, so test replies don't inflate the totals.
const TEST_HOUSEHOLD = /^test\b/i;

export type TrackerGuest = {
  id: string;
  name: string;
  firstName: string;
  isChild: boolean;
  isPlusOne: boolean;
  status: 'pending' | 'attending' | 'declined';
  dietary: string | null; // display label, null when none
  dietaryDetail: string | null;
};

export type TrackerAnswer = {
  questionId: string;
  question: string;
  type: string;
  text: string; // display text (songs flattened to "Artist — Song")
  answeredAt: string;
};

export type TrackerHousehold = {
  id: string;
  name: string;
  slug: string;
  tags: string[];
  guests: TrackerGuest[];
  plusOneSlots: number; // allowance not yet used
  stage: Stage;
  attending: number;
  declined: number;
  pending: number;
  invite: {
    status: InviteStatus;
    firstSentAt: string | null;
    channels: Channel[];
  };
  firstRepliedAt: string | null;
  lastRepliedAt: string | null;
  replyChanges: number;
  repliedWithoutDate: boolean; // replied before submissions were logged (13 Dec 2026)
  opens: {
    count: number;
    isEstimate: boolean;
    firstAt: string | null;
    lastAt: string | null;
  };
  answers: TrackerAnswer[];
  hasMessage: boolean;
  hasDietary: boolean; // an attending guest has a requirement
};

export type ActivityItem = {
  householdId: string;
  householdName: string;
  at: string;
  isFirst: boolean;
};

export type ChoiceResult = {
  kind: 'choice';
  id: string;
  question: string;
  isActive: boolean;
  options: Array<{ label: string; count: number; households: string[] }>;
  answered: number;
  unanswered: string[]; // replied-and-attending households with no answer
};

export type ListResult = {
  kind: 'list';
  id: string;
  question: string;
  type: string;
  isActive: boolean;
  entries: Array<{ householdId: string; householdName: string; text: string; at: string }>;
};

export type QuestionResult = ChoiceResult | ListResult;

export type DietaryGroup = {
  label: string;
  guests: Array<{ name: string; householdName: string; detail: string | null }>;
};

export type TrackerData = {
  households: TrackerHousehold[];
  questions: QuestionResult[];
  dietary: DietaryGroup[];
  activity: ActivityItem[];
  excludedTestHouseholds: number;
  cutoffDate: string | null;
  daysToCutoff: number | null;
  totals: {
    households: number;
    guests: number;
    attending: number;
    attendingAdults: number;
    attendingChildren: number;
    declined: number;
    awaitingGuests: number;
    awaitingHouseholds: number;
    replied: number;
    inviteSent: number;
    inviteFailed: number;
    plusOnesAdded: number;
    plusOneAllowance: number;
    split: number;
    withMessage: number;
    stages: Record<Stage, number>;
  };
};

export function formatDietary(value: string): string {
  const spaced = value.replace(/_/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function formatAnswer(type: string, text: string): string {
  if (type === 'yes_no') return text === 'yes' ? 'Yes' : text === 'no' ? 'No' : text;
  if (type !== 'song') return text;
  try {
    const { artist, song } = JSON.parse(text) as { artist?: string; song?: string };
    return [artist?.trim(), song?.trim()].filter(Boolean).join(' — ');
  } catch {
    return text;
  }
}

function melbourneToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(new Date());
}

function daysBetween(fromIsoDate: string, toIsoDate: string): number {
  const ms = Date.parse(`${toIsoDate}T00:00:00Z`) - Date.parse(`${fromIsoDate}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

const STAGE_ORDER: Record<Stage, number> = { opened: 0, sent: 1, not_sent: 2, replied: 3 };

export async function getRsvpTrackerData(): Promise<TrackerData> {
  const [householdsRes, guestsRes, tagsRes, questionsRes, answersRes, submissionsRes, commsRes, opensRes, settings] =
    await Promise.all([
      supabaseServer.from('households').select('id,name,slug,plus_one_allowance'),
      supabaseServer
        .from('guests')
        .select(
          'id,household_id,first_name,last_name,is_child,is_plus_one,rsvp_status,dietary_requirement,dietary_other,display_order,created_at'
        ),
      supabaseServer.from('guest_tags').select('household_id,tag'),
      supabaseServer
        .from('custom_questions')
        .select('id,question_text,question_type,options,display_order,is_active')
        .order('display_order', { ascending: true }),
      supabaseServer.from('custom_answers').select('guest_id,question_id,answer_text,created_at'),
      supabaseServer
        .from('rsvp_submissions')
        .select('household_id,submitted_at,is_first_submission')
        .order('submitted_at', { ascending: false }),
      supabaseServer
        .from('communications')
        .select('household_id,type,status,sent_at,is_custom')
        .eq('phase', 'invitation')
        .eq('direction', 'outbound'),
      supabaseServer
        .from('household_phase_opens')
        .select('household_id,open_count,first_opened_at,last_opened_at,count_is_estimate')
        .eq('phase', 'invitation'),
      getSettings(),
    ]);

  for (const res of [householdsRes, guestsRes, tagsRes, questionsRes, answersRes, submissionsRes, commsRes, opensRes]) {
    if (res.error) throw new Error(`RSVP tracker: ${res.error.message}`);
  }

  const allHouseholds = householdsRes.data ?? [];
  const realHouseholds = allHouseholds.filter((h) => !TEST_HOUSEHOLD.test(h.name));
  const excludedTestHouseholds = allHouseholds.length - realHouseholds.length;
  const realIds = new Set(realHouseholds.map((h) => h.id));

  // ── Group everything by household ──
  const group = <T extends { household_id: string }>(rows: T[]) => {
    const map = new Map<string, T[]>();
    for (const row of rows) {
      if (!realIds.has(row.household_id)) continue;
      const list = map.get(row.household_id) ?? [];
      list.push(row);
      map.set(row.household_id, list);
    }
    return map;
  };

  const guests = guestsRes.data ?? [];
  const guestsByHousehold = group(guests);
  const guestHousehold = new Map(guests.map((g) => [g.id, g.household_id]));
  const tagsByHousehold = group(tagsRes.data ?? []);
  const submissionsByHousehold = group(submissionsRes.data ?? []);
  const commsByHousehold = group(commsRes.data ?? []);
  const opensByHousehold = new Map((opensRes.data ?? []).map((o) => [o.household_id, o]));

  const questions = questionsRes.data ?? [];
  const questionById = new Map(questions.map((q) => [q.id, q]));
  const answersByHousehold = new Map<string, TrackerAnswer[]>();
  for (const a of answersRes.data ?? []) {
    const householdId = guestHousehold.get(a.guest_id);
    const q = questionById.get(a.question_id);
    if (!householdId || !realIds.has(householdId) || !q || !a.answer_text) continue;
    const list = answersByHousehold.get(householdId) ?? [];
    list.push({
      questionId: q.id,
      question: q.question_text,
      type: q.question_type,
      text: formatAnswer(q.question_type, a.answer_text),
      answeredAt: a.created_at,
    });
    answersByHousehold.set(householdId, list);
  }

  const textareaIds = new Set(questions.filter((q) => q.question_type === 'textarea').map((q) => q.id));

  // ── Households ──
  const households: TrackerHousehold[] = realHouseholds.map((h) => {
    const hGuests = [...(guestsByHousehold.get(h.id) ?? [])].sort(
      (a, b) =>
        Number(a.is_plus_one) - Number(b.is_plus_one) ||
        (a.display_order ?? 0) - (b.display_order ?? 0) ||
        a.created_at.localeCompare(b.created_at)
    );
    const trackerGuests: TrackerGuest[] = hGuests.map((g) => ({
      id: g.id,
      name: `${g.first_name} ${g.last_name ?? ''}`.trim(),
      firstName: g.first_name,
      isChild: !!g.is_child,
      isPlusOne: !!g.is_plus_one,
      status: g.rsvp_status === 'attending' || g.rsvp_status === 'declined' ? g.rsvp_status : 'pending',
      dietary: g.dietary_requirement && g.dietary_requirement !== 'none' ? formatDietary(g.dietary_requirement) : null,
      dietaryDetail: g.dietary_other ?? null,
    }));

    const attending = trackerGuests.filter((g) => g.status === 'attending').length;
    const declined = trackerGuests.filter((g) => g.status === 'declined').length;
    const pending = trackerGuests.length - attending - declined;
    const hasReplied = attending + declined > 0;

    // Replies (newest first from the query).
    const subs = submissionsByHousehold.get(h.id) ?? [];
    const firstRepliedAt = subs.length > 0 ? subs[subs.length - 1].submitted_at : null;
    const lastRepliedAt = subs.length > 0 ? subs[0].submitted_at : null;

    // Invitation: template sends before the first reply.
    const inviteSends = (commsByHousehold.get(h.id) ?? [])
      .filter((c) => !c.is_custom && (!firstRepliedAt || c.sent_at < firstRepliedAt))
      .sort((a, b) => a.sent_at.localeCompare(b.sent_at));
    const succeeded = inviteSends.filter((c) => c.status === 'sent');
    const failed = inviteSends.some((c) => c.status === 'failed' || c.status === 'bounced');
    const inviteStatus: InviteStatus = succeeded.length > 0 ? 'sent' : failed ? 'failed' : 'not_sent';
    const channels = Array.from(new Set(succeeded.map((c) => c.type as Channel))).sort() as Channel[];

    const opens = opensByHousehold.get(h.id);
    const openCount = opens?.open_count ?? 0;

    const stage: Stage = hasReplied ? 'replied' : openCount > 0 ? 'opened' : inviteStatus === 'sent' ? 'sent' : 'not_sent';

    const answers = (answersByHousehold.get(h.id) ?? []).sort(
      (a, b) => questions.findIndex((q) => q.id === a.questionId) - questions.findIndex((q) => q.id === b.questionId)
    );
    const plusOnesAdded = trackerGuests.filter((g) => g.isPlusOne).length;

    return {
      id: h.id,
      name: h.name,
      slug: h.slug,
      tags: Array.from(new Set((tagsByHousehold.get(h.id) ?? []).map((t) => t.tag))).sort(),
      guests: trackerGuests,
      plusOneSlots: Math.max(0, (h.plus_one_allowance ?? 0) - plusOnesAdded),
      stage,
      attending,
      declined,
      pending,
      invite: { status: inviteStatus, firstSentAt: succeeded[0]?.sent_at ?? null, channels },
      firstRepliedAt,
      lastRepliedAt,
      replyChanges: subs.filter((s) => !s.is_first_submission).length,
      repliedWithoutDate: hasReplied && subs.length === 0,
      opens: {
        count: openCount,
        isEstimate: !!opens?.count_is_estimate,
        firstAt: opens?.first_opened_at ?? null,
        lastAt: opens?.last_opened_at ?? null,
      },
      answers,
      hasMessage: answers.some((a) => textareaIds.has(a.questionId)),
      hasDietary: trackerGuests.some((g) => g.status === 'attending' && g.dietary),
    };
  });

  // Unfinished stages first (most actionable at the top), then by name.
  households.sort((a, b) => STAGE_ORDER[a.stage] - STAGE_ORDER[b.stage] || a.name.localeCompare(b.name));
  const householdById = new Map(households.map((h) => [h.id, h]));

  // ── Question results ──
  const repliedAttending = households.filter((h) => h.attending > 0);
  const questionResults: QuestionResult[] = questions.map((q) => {
    const entries = households.flatMap((h) =>
      h.answers.filter((a) => a.questionId === q.id).map((a) => ({ household: h, answer: a }))
    );
    if (q.question_type === 'dropdown' || q.question_type === 'yes_no') {
      const labels: string[] = q.question_type === 'yes_no' ? ['Yes', 'No'] : [...(q.options ?? [])];
      for (const e of entries) if (!labels.includes(e.answer.text)) labels.push(e.answer.text);
      const answeredIds = new Set(entries.map((e) => e.household.id));
      return {
        kind: 'choice',
        id: q.id,
        question: q.question_text,
        isActive: q.is_active,
        answered: entries.length,
        options: labels.map((label) => {
          const matching = entries.filter((e) => e.answer.text === label).map((e) => e.household.name);
          return { label, count: matching.length, households: matching };
        }),
        unanswered: repliedAttending.filter((h) => !answeredIds.has(h.id)).map((h) => h.name),
      };
    }
    return {
      kind: 'list',
      id: q.id,
      question: q.question_text,
      type: q.question_type,
      isActive: q.is_active,
      entries: entries
        .map((e) => ({
          householdId: e.household.id,
          householdName: e.household.name,
          text: e.answer.text,
          at: e.household.lastRepliedAt ?? e.answer.answeredAt,
        }))
        .sort((a, b) => b.at.localeCompare(a.at)),
    };
  });

  // ── Dietary list for the caterer (attending guests only) ──
  const dietaryMap = new Map<string, DietaryGroup>();
  for (const h of households) {
    for (const g of h.guests) {
      if (g.status !== 'attending' || !g.dietary) continue;
      const group = dietaryMap.get(g.dietary) ?? { label: g.dietary, guests: [] };
      group.guests.push({ name: g.name, householdName: h.name, detail: g.dietaryDetail });
      dietaryMap.set(g.dietary, group);
    }
  }
  const dietary = Array.from(dietaryMap.values()).sort(
    (a, b) => b.guests.length - a.guests.length || a.label.localeCompare(b.label)
  );

  // ── Latest replies ──
  const activity: ActivityItem[] = (submissionsRes.data ?? [])
    .filter((s) => householdById.has(s.household_id))
    .slice(0, 8)
    .map((s) => ({
      householdId: s.household_id,
      householdName: householdById.get(s.household_id)!.name,
      at: s.submitted_at,
      isFirst: s.is_first_submission,
    }));

  // ── Totals ──
  const allGuests = households.flatMap((h) => h.guests);
  const attendingGuests = allGuests.filter((g) => g.status === 'attending');
  const stages: Record<Stage, number> = { not_sent: 0, sent: 0, opened: 0, replied: 0 };
  for (const h of households) stages[h.stage] += 1;

  const cutoffDate = settings.rsvp_cutoff_date || null;

  return {
    households,
    questions: questionResults,
    dietary,
    activity,
    excludedTestHouseholds,
    cutoffDate,
    daysToCutoff: cutoffDate ? daysBetween(melbourneToday(), cutoffDate) : null,
    totals: {
      households: households.length,
      guests: allGuests.length,
      attending: attendingGuests.length,
      attendingAdults: attendingGuests.filter((g) => !g.isChild).length,
      attendingChildren: attendingGuests.filter((g) => g.isChild).length,
      declined: allGuests.filter((g) => g.status === 'declined').length,
      awaitingGuests: allGuests.filter((g) => g.status === 'pending').length,
      awaitingHouseholds: households.filter((h) => h.stage !== 'replied').length,
      replied: stages.replied,
      inviteSent: households.filter((h) => h.invite.status === 'sent').length,
      inviteFailed: households.filter((h) => h.invite.status === 'failed').length,
      plusOnesAdded: allGuests.filter((g) => g.isPlusOne).length,
      plusOneAllowance: realHouseholds.reduce((sum, h) => sum + (h.plus_one_allowance ?? 0), 0),
      split: households.filter((h) => h.attending > 0 && h.declined > 0).length,
      withMessage: households.filter((h) => h.hasMessage).length,
      stages,
    },
  };
}
