import Link from 'next/link';
import { requireAdminAuth } from '@/lib/adminAuth';
import { supabaseServer, getCurrentPhase, type PhaseName } from '@/lib/supabase';
import CommsClient from './CommsClient';
import type { EmailTemplateRow, SmsTemplateRow } from './templates/page';
import { EMAIL_TEMPLATE_TITLES, PHASE_LABELS, PHASE_TEMPLATE_MAP } from '@/lib/email/templateInfo';

export type CommsStatus = 'not_sent' | 'sent' | 'failed' | 'partial';

export type CommsSummaryGuest = {
  id: string;
  first_name: string;
  last_name: string;
  mobile: string | null;
  email: string | null;
  comms_sms: boolean;
  comms_email: boolean;
};

export type CommsSummaryRow = {
  id: string;
  name: string;
  slug: string;
  tags: string[];
  guestCount: number;
  smsReadyCount: number;
  emailReadyCount: number;
  smsStatus: CommsStatus;
  emailStatus: CommsStatus;
  lastContacted: string | null;
  hasPendingRsvp: boolean;
  // Invite link opens while the viewed phase was live (household_phase_opens).
  linkOpened: boolean;
  openCount: number;
  lastOpenedAt: string | null;
  // Backfilled from lifetime totals: the count is a minimum, not exact.
  openCountIsEstimate: boolean;
  guests: CommsSummaryGuest[];
};

function deriveStatus(comms: Array<{ status: string }>): CommsStatus {
  if (comms.length === 0) return 'not_sent';
  const statuses = new Set(comms.map((c) => c.status));
  if (statuses.has('failed') && statuses.has('sent')) return 'partial';
  if (statuses.has('failed')) return 'failed';
  return 'sent';
}

function SummaryCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-3xl border border-admin-sand/20 bg-white p-6">
      <p className="text-sm uppercase tracking-[0.3em] text-admin-green">{label}</p>
      <p className="mt-4 text-4xl font-semibold text-admin-ink">{value}</p>
      {sub ? <p className="mt-2 text-sm text-admin-persimmon">{sub}</p> : null}
    </div>
  );
}

const PHASES: PhaseName[] = ['save_the_date', 'invitation', 'pre_wedding', 'thank_you'];

function isPhase(value: unknown): value is PhaseName {
  return typeof value === 'string' && (PHASES as string[]).includes(value);
}

export default async function CommsPage({ searchParams }: { searchParams?: Promise<{ phase?: string }> }) {
  await requireAdminAuth();
  const { phase: requestedPhase } = (await searchParams) ?? {};

  const [householdsRes, tagsRes, guestsRes, commsRes, unreadRes, phaseRes, templatesRes, smsTemplatesRes, opensRes] = await Promise.all([
    supabaseServer.from('households').select('id,name,slug').order('created_at', { ascending: false }),
    supabaseServer.from('guest_tags').select('household_id,tag'),
    supabaseServer
      .from('guests')
      .select('id,household_id,first_name,last_name,mobile,email,comms_email,comms_sms,rsvp_status'),
    // Outbound only (replies aren't "sent"), all phases; filtered to the viewed phase below.
    supabaseServer
      .from('communications')
      .select('household_id,type,status,sent_at,phase,opened_at')
      .eq('direction', 'outbound')
      .order('sent_at', { ascending: false }),
    supabaseServer
      .from('communications')
      .select('id', { count: 'exact', head: true })
      .eq('direction', 'inbound')
      .is('read_at', null),
    getCurrentPhase(),
    supabaseServer
      .from('email_templates')
      .select('id, key, phase, subject, body, trigger_type, is_active, updated_at')
      .eq('channel', 'email'),
    supabaseServer
      .from('email_templates')
      .select('id, key, phase, body, trigger_type, is_active, updated_at')
      .eq('channel', 'sms'),
    supabaseServer.from('household_phase_opens').select('household_id,phase,open_count,last_opened_at,count_is_estimate'),
  ]);

  const households = householdsRes.data ?? [];
  const tags = tagsRes.data ?? [];
  const guests = guestsRes.data ?? [];
  const unreadReplies = unreadRes.count ?? 0;

  const currentPhase: PhaseName = (phaseRes.data?.current_phase as PhaseName) ?? 'save_the_date';
  // The phase being looked at: ?phase= if valid, otherwise whatever is live.
  const viewPhase: PhaseName = isPhase(requestedPhase) ? requestedPhase : currentPhase;

  // Everything below (sent status, last contacted, tabs, sent today, failed,
  // open rate, opens) is for the viewed phase only. Each send records the phase
  // that was live when it went out.
  const comms = (commsRes.data ?? []).filter((c) => c.phase === viewPhase);
  const opensByHousehold = new Map(
    (opensRes.data ?? []).filter((o) => o.phase === viewPhase).map((o) => [o.household_id, o])
  );
  const emailEngagement = comms.filter((c) => c.type === 'email' && c.status === 'sent');
  const openRatePct =
    emailEngagement.length > 0
      ? Math.round((emailEngagement.filter((r) => r.opened_at).length / emailEngagement.length) * 100)
      : null;
  const emailTemplates = (templatesRes.data ?? []) as EmailTemplateRow[];
  const smsTemplates = (smsTemplatesRes.data ?? []) as SmsTemplateRow[];

  const primaryKey = PHASE_TEMPLATE_MAP[currentPhase];
  const primaryTemplate = emailTemplates.find((t) => t.key === primaryKey);
  const primaryTemplateActive = !!primaryTemplate?.is_active;
  const smsPrimaryTemplate = smsTemplates.find((t) => t.key === primaryKey);
  const smsPrimaryTemplateActive = !!smsPrimaryTemplate?.is_active;

  // "Sent today" = people invited today: every guest in a household whose first
  // successful send for the viewed phase was today. A resend or reminder to a
  // household already sent on an earlier day doesn't count again. "Today" is
  // Melbourne time (the server runs on UTC).
  const melbourneDate = (d: Date) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(d);
  const todayMelbourne = melbourneDate(new Date());
  const firstSentAtByHousehold = new Map<string, string>();
  for (const c of comms) {
    if (c.status !== 'sent') continue;
    const prev = firstSentAtByHousehold.get(c.household_id);
    if (!prev || new Date(c.sent_at) < new Date(prev)) firstSentAtByHousehold.set(c.household_id, c.sent_at);
  }
  const householdsSentToday = new Set(
    [...firstSentAtByHousehold].filter(([, at]) => melbourneDate(new Date(at)) === todayMelbourne).map(([id]) => id)
  );
  const sentToday = guests.filter((g) => householdsSentToday.has(g.household_id)).length;
  const totalFailed = comms.filter((c) => c.status === 'failed').length;
  const smsReadyTotal = guests.filter((g: any) => g.comms_sms !== false).length;
  const emailReadyTotal = guests.filter((g: any) => g.comms_email !== false).length;

  const sentHouseholds = new Set(comms.filter((c) => c.status === 'sent').map((c) => c.household_id)).size;
  const openedHouseholds = households.filter((h) => (opensByHousehold.get(h.id)?.open_count ?? 0) > 0).length;

  const rows: CommsSummaryRow[] = households.map((household) => {
    const householdTags = tags.filter((t) => t.household_id === household.id).map((t) => t.tag);
    const householdGuests = guests.filter((g) => g.household_id === household.id);
    const householdComms = comms.filter((c) => c.household_id === household.id);
    const smsComms = householdComms.filter((c) => c.type === 'sms');
    const emailComms = householdComms.filter((c) => c.type === 'email');

    let lastContacted: string | null = null;
    if (householdComms.length > 0) {
      const sorted = [...householdComms].sort(
        (a, b) => new Date(b.sent_at).getTime() - new Date(a.sent_at).getTime()
      );
      lastContacted = sorted[0].sent_at;
    }

    const hasPendingRsvp = householdGuests.some(
      (g: any) => g.rsvp_status !== 'attending' && g.rsvp_status !== 'declined'
    );

    return {
      id: household.id,
      name: household.name,
      slug: household.slug,
      tags: [...new Set(householdTags)],
      guestCount: householdGuests.length,
      smsReadyCount: householdGuests.filter((g: any) => g.comms_sms !== false).length,
      emailReadyCount: householdGuests.filter((g: any) => g.comms_email !== false).length,
      smsStatus: deriveStatus(smsComms),
      emailStatus: deriveStatus(emailComms),
      lastContacted,
      hasPendingRsvp,
      linkOpened: (opensByHousehold.get(household.id)?.open_count ?? 0) > 0,
      openCount: opensByHousehold.get(household.id)?.open_count ?? 0,
      lastOpenedAt: opensByHousehold.get(household.id)?.last_opened_at ?? null,
      openCountIsEstimate: opensByHousehold.get(household.id)?.count_is_estimate ?? false,
      guests: householdGuests.map((g: any) => ({
        id: g.id,
        first_name: g.first_name,
        last_name: g.last_name,
        mobile: g.mobile ?? null,
        email: g.email ?? null,
        comms_sms: g.comms_sms !== false,
        comms_email: g.comms_email !== false,
      })),
    };
  });

  return (
    <div className="space-y-8">
      <div className="rounded-3xl border border-admin-sand/20 bg-white p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm uppercase tracking-[0.3em] text-admin-green">Communications</p>
            <h1 className="mt-2 text-3xl font-semibold text-admin-ink">Comms dashboard</h1>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href="/admin/comms/templates"
              className="rounded-full border-admin-sand/40 bg-white px-4 py-2 text-sm text-admin-ink/80 transition hover:border-admin-green/40 hover:text-admin-green"
            >
              Templates
            </a>
            <a
              href="/admin/comms/inbox"
              className="rounded-full border-admin-sand/40 bg-white px-4 py-2 text-sm text-admin-ink/80 transition hover:border-admin-green/40 hover:text-admin-green"
            >
              Inbox{unreadReplies > 0 ? ` (${unreadReplies})` : ''}
            </a>
            <a
              href="/admin/comms/log"
              className="rounded-full border-admin-sand/40 bg-white px-4 py-2 text-sm text-admin-ink/80 transition hover:border-admin-green/40 hover:text-admin-green"
            >
              Log
            </a>
            <a
              href="/admin"
              className="rounded-full border-admin-sand/40 bg-white px-4 py-2 text-sm text-admin-ink/80 transition hover:border-admin-green/40 hover:text-admin-green"
            >
              ← Dashboard
            </a>
          </div>
        </div>
      </div>

      <div className="space-y-3 rounded-2xl border border-admin-sand/20 bg-white px-6 py-4 text-sm text-admin-ink/70">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Show comms for phase">
          <span className="mr-1 text-xs uppercase tracking-[0.25em] text-admin-ink/50">Showing</span>
          {PHASES.map((p) => (
            <Link
              key={p}
              href={p === currentPhase ? '/admin/comms' : `/admin/comms?phase=${p}`}
              aria-current={p === viewPhase ? 'page' : undefined}
              className={`rounded-full border px-4 py-1.5 text-sm transition ${
                p === viewPhase
                  ? 'border-admin-green bg-admin-green text-admin-bone'
                  : 'border-admin-sand/40 bg-white text-admin-ink/75 hover:border-admin-green/40 hover:text-admin-green'
              }`}
            >
              {PHASE_LABELS[p]}
              {p === currentPhase ? ' (live)' : ''}
            </Link>
          ))}
        </div>
        {viewPhase !== currentPhase ? (
          <p className="rounded-xl bg-admin-warning-bg px-4 py-3 text-admin-warning">
            You&apos;re looking at the {PHASE_LABELS[viewPhase]} history: who was sent it and who opened it while it was
            live. Sending still uses the live phase ({PHASE_LABELS[currentPhase]}), so &ldquo;Email unsent only&rdquo; is
            off here.{' '}
            <Link href="/admin/comms" className="underline">
              Back to {PHASE_LABELS[currentPhase]}
            </Link>
          </p>
        ) : null}
        <p>
        Current phase: <span className="font-semibold text-admin-ink">{PHASE_LABELS[currentPhase]}</span>
        {primaryTemplateActive ? (
          <> — the Email button sends the &ldquo;{EMAIL_TEMPLATE_TITLES[primaryKey]}&rdquo; email.</>
        ) : (
          <>
            {' '}
            — no active email template is set for this phase; the Email button won&apos;t send anything until one is
            activated on the{' '}
            <a href="/admin/comms/templates" className="underline transition hover:text-admin-ink">
              Templates page
            </a>
            .
          </>
        )}
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-4 lg:grid-cols-7">
        <SummaryCard label="Total households" value={`${households.length}`} />
        <SummaryCard label="SMS-ready guests" value={`${smsReadyTotal}`} />
        <SummaryCard label="Email-ready guests" value={`${emailReadyTotal}`} />
        <SummaryCard
          label="Sent today"
          value={`${sentToday}`}
          sub={
            totalFailed > 0
              ? `${totalFailed} failed this phase`
              : householdsSentToday.size > 0
                ? `guests in ${householdsSentToday.size} household${householdsSentToday.size === 1 ? '' : 's'}`
                : undefined
          }
        />
        <SummaryCard
          label="Opened"
          value={`${openedHouseholds}`}
          sub={`of ${sentHouseholds} household${sentHouseholds === 1 ? '' : 's'} sent`}
        />
        <SummaryCard
          label="Unread replies"
          value={`${unreadReplies}`}
          sub={unreadReplies > 0 ? 'Check the Inbox' : undefined}
        />
        <SummaryCard label="Email open rate" value={openRatePct === null ? '—' : `${openRatePct}%`} />
      </div>

      <CommsClient
        rows={rows}
        templates={emailTemplates}
        smsTemplates={smsTemplates}
        currentPhase={currentPhase}
        viewPhase={viewPhase}
        defaultTemplateKey={primaryTemplateActive ? primaryKey : null}
        defaultSmsTemplateKey={smsPrimaryTemplateActive ? primaryKey : null}
      />
    </div>
  );
}
