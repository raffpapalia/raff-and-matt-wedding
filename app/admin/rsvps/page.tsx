import type { ReactNode } from 'react';
import { requireAdminAuth } from '@/lib/adminAuth';
import { getRsvpTrackerData, type QuestionResult, type DietaryGroup, type Stage } from '@/lib/rsvpTracker';
import RsvpTrackerClient from './RsvpTrackerClient';
import CopyTextButton from './CopyTextButton';
import { STAGE_META, formatDay } from './stageMeta';

// ─── Small pieces ─────────────────────────────────────────────────────────────

function Kpi({
  label,
  value,
  of,
  detail,
  hero = false,
}: {
  label: string;
  value: number;
  of?: number;
  detail: ReactNode;
  hero?: boolean;
}) {
  return (
    <div
      className={`rounded-3xl border p-5 ${
        hero ? 'border-admin-ink bg-admin-ink text-admin-bone' : 'border-admin-sand/20 bg-white text-admin-ink'
      }`}
    >
      <p className={`text-xs uppercase tracking-[0.25em] ${hero ? 'text-admin-bone/60' : 'text-admin-green'}`}>{label}</p>
      <p className={`mt-3 font-semibold tabular-nums ${hero ? 'text-5xl' : 'text-4xl'}`}>
        {value}
        {of !== undefined && <span className={`text-lg ${hero ? 'text-admin-bone/50' : 'text-admin-ink/40'}`}> / {of}</span>}
      </p>
      <p className={`mt-2 text-sm ${hero ? 'text-admin-bone/70' : 'text-admin-ink/60'}`}>{detail}</p>
    </div>
  );
}

const PIPELINE_ORDER: Stage[] = ['replied', 'opened', 'sent', 'not_sent'];

function Pipeline({ stages, households, guests }: { stages: Record<Stage, number>; households: number; guests: number }) {
  const total = households || 1;
  return (
    <div className="space-y-4 rounded-3xl border border-admin-sand/20 bg-white p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm uppercase tracking-[0.3em] text-admin-green">Invitation pipeline</p>
        <p className="text-sm text-admin-ink/60">
          {households} households · {guests} guests
        </p>
      </div>
      <div className="flex h-4 overflow-hidden rounded-full bg-admin-ink/10" role="img" aria-label="Households by stage">
        {PIPELINE_ORDER.map((stage) => (
          <div
            key={stage}
            className={`h-full transition-all ${STAGE_META[stage].bar}`}
            style={{ width: `${(stages[stage] / total) * 100}%` }}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-admin-ink/70">
        {PIPELINE_ORDER.map((stage) => (
          <span key={stage} className="inline-flex items-center gap-2">
            <span className={`h-2.5 w-2.5 rounded-sm ${STAGE_META[stage].bar}`} />
            {STAGE_META[stage].label}
            <span className="font-semibold tabular-nums text-admin-ink">{stages[stage]}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

function ChoiceQuestion({ q }: { q: Extract<QuestionResult, { kind: 'choice' }> }) {
  const max = Math.max(1, ...q.options.map((o) => o.count), q.unanswered.length);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold text-admin-ink">{q.question}</h3>
        <span className="text-xs text-admin-ink/50">
          {q.answered} answer{q.answered === 1 ? '' : 's'}
        </span>
      </div>
      <div className="space-y-2.5">
        {q.options.map((o) => (
          <div key={o.label}>
            <div className="grid grid-cols-[minmax(0,1fr)_2rem] items-center gap-3 sm:grid-cols-[12rem_minmax(0,1fr)_2rem]">
              <span className="truncate text-sm text-admin-ink/80">{o.label}</span>
              <span className="col-span-2 row-start-2 h-2 overflow-hidden rounded-full bg-admin-ink/10 sm:col-span-1 sm:row-start-auto">
                <span className="block h-full rounded-full bg-admin-green" style={{ width: `${(o.count / max) * 100}%` }} />
              </span>
              <span className="row-start-1 text-right text-sm font-semibold tabular-nums sm:row-start-auto">{o.count}</span>
            </div>
            {o.households.length > 0 && <p className="mt-1 text-xs text-admin-ink/50">{o.households.join(', ')}</p>}
          </div>
        ))}
        {q.unanswered.length > 0 && (
          <div>
            <div className="grid grid-cols-[minmax(0,1fr)_2rem] items-center gap-3 sm:grid-cols-[12rem_minmax(0,1fr)_2rem]">
              <span className="text-sm text-admin-ink/50">Coming, didn&apos;t answer</span>
              <span className="col-span-2 row-start-2 h-2 overflow-hidden rounded-full bg-admin-ink/10 sm:col-span-1 sm:row-start-auto">
                <span
                  className="block h-full rounded-full bg-admin-sand/60"
                  style={{ width: `${(q.unanswered.length / max) * 100}%` }}
                />
              </span>
              <span className="row-start-1 text-right text-sm tabular-nums text-admin-ink/50 sm:row-start-auto">
                {q.unanswered.length}
              </span>
            </div>
            <p className="mt-1 text-xs text-admin-ink/50">{q.unanswered.join(', ')}</p>
          </div>
        )}
      </div>
    </div>
  );
}

const LIST_PREVIEW = 3;

function ListQuestion({ q }: { q: Extract<QuestionResult, { kind: 'list' }> }) {
  const renderEntry = (e: (typeof q.entries)[number]) => (
    <li key={e.householdId}>
      <p className="text-sm font-semibold text-admin-ink">
        {e.householdName} <span className="font-normal text-admin-ink/40">· {formatDay(e.at)}</span>
      </p>
      {q.type === 'textarea' ? (
        <blockquote className="mt-1 whitespace-pre-line border-l-2 border-admin-sand/60 pl-4 text-sm italic leading-relaxed text-admin-ink/70">
          {e.text}
        </blockquote>
      ) : (
        <p className="mt-0.5 text-sm text-admin-ink/70">{e.text}</p>
      )}
    </li>
  );
  const shown = q.entries.slice(0, LIST_PREVIEW);
  const rest = q.entries.slice(LIST_PREVIEW);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold text-admin-ink">{q.question}</h3>
        <span className="text-xs text-admin-ink/50">
          {q.entries.length} {q.type === 'textarea' ? 'message' : 'answer'}
          {q.entries.length === 1 ? '' : 's'}
        </span>
      </div>
      {q.entries.length === 0 ? (
        <p className="text-sm italic text-admin-ink/50">No answers yet.</p>
      ) : (
        <>
          <ul className="space-y-4">{shown.map(renderEntry)}</ul>
          {rest.length > 0 && (
            <details className="group">
              <summary className="cursor-pointer list-none text-sm font-medium text-admin-green hover:text-admin-green/80">
                <span className="group-open:hidden">Show {rest.length} more</span>
                <span className="hidden group-open:inline">Show fewer</span>
              </summary>
              <ul className="mt-4 space-y-4">{rest.map(renderEntry)}</ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}

function QuestionBlock({ q }: { q: QuestionResult }) {
  return q.kind === 'choice' ? <ChoiceQuestion q={q} /> : <ListQuestion q={q} />;
}

function dietaryCopyText(groups: DietaryGroup[]): string {
  return groups
    .map(
      (g) =>
        `${g.label} (${g.guests.length})\n` +
        g.guests.map((x) => `- ${x.name}${x.detail ? `: ${x.detail}` : ''}`).join('\n')
    )
    .join('\n\n');
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default async function AdminRsvpsPage() {
  await requireAdminAuth();
  const data = await getRsvpTrackerData();
  const { totals } = data;

  const activeQuestions = data.questions.filter((q) => q.isActive);
  const inactiveQuestions = data.questions.filter((q) => !q.isActive);
  const dietaryCount = data.dietary.reduce((sum, g) => sum + g.guests.length, 0);
  // Still to send: no invitation yet and no reply (a household that replied
  // without being sent one doesn't need it).
  const stillToSend = data.households.filter((h) => h.invite.status !== 'sent' && h.stage !== 'replied').length;
  const repliedPct =totals.households > 0 ? Math.round((totals.replied / totals.households) * 100) : 0;
  const cutoffLabel = data.cutoffDate
    ? new Date(`${data.cutoffDate}T00:00:00Z`).toLocaleDateString('en-AU', {
        weekday: 'short',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : null;

  return (
    <div className="space-y-6 lg:space-y-8">
      {/* Header */}
      <div className="rounded-3xl border border-admin-sand/20 bg-white p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-5">
          <div>
            <p className="text-sm uppercase tracking-[0.3em] text-admin-green">RSVPs</p>
            <h1 className="mt-2 text-3xl font-semibold text-admin-ink">RSVP tracker</h1>
            <p className="mt-2 text-sm text-admin-ink/60">
              Who&apos;s been sent the invitation, who&apos;s replied, and what they told you.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {cutoffLabel && data.daysToCutoff !== null && (
              <div className="flex items-center gap-4 rounded-2xl border border-admin-sand/30 px-4 py-2.5">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.25em] text-admin-ink/50">RSVPs close</p>
                  <p className="text-sm font-semibold text-admin-ink">{cutoffLabel}</p>
                </div>
                <div className="text-right">
                  {data.daysToCutoff >= 0 ? (
                    <>
                      <p className="text-2xl font-semibold tabular-nums text-admin-green">{data.daysToCutoff}</p>
                      <p className="text-xs text-admin-ink/50">day{data.daysToCutoff === 1 ? '' : 's'} to go</p>
                    </>
                  ) : (
                    <p className="text-sm font-semibold text-admin-persimmon">Closed</p>
                  )}
                </div>
              </div>
            )}
            <a
              href="/admin/api/rsvps/export"
              className="rounded-full bg-admin-green px-4 py-2 text-sm font-semibold text-admin-bone transition hover:bg-admin-green/90"
            >
              Export CSV
            </a>
          </div>
        </div>
      </div>

      {/* Headline numbers */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <div className="col-span-2 md:col-span-1 xl:col-span-1">
          <Kpi
            hero
            label="Coming"
            value={totals.attending}
            detail={
              <>
                {totals.attendingAdults} adult{totals.attendingAdults === 1 ? '' : 's'} · {totals.attendingChildren}{' '}
                {totals.attendingChildren === 1 ? 'child' : 'children'}
              </>
            }
          />
        </div>
        <Kpi
          label="Awaiting"
          value={totals.awaitingGuests}
          detail={`guests in ${totals.awaitingHouseholds} household${totals.awaitingHouseholds === 1 ? '' : 's'}`}
        />
        <Kpi label="Declined" value={totals.declined} detail={`guest${totals.declined === 1 ? '' : 's'}`} />
        <Kpi
          label="Invitation sent"
          value={totals.inviteSent}
          of={totals.households}
          detail={
            totals.inviteFailed > 0 ? (
              <span className="text-admin-persimmon">{totals.inviteFailed} failed to send</span>
            ) : (
              `households · ${stillToSend} still to send`
            )
          }
        />
        <Kpi label="Replied" value={totals.replied} of={totals.households} detail={`households · ${repliedPct}%`} />
        <Kpi
          label="Plus-ones"
          value={totals.plusOnesAdded}
          of={totals.plusOneAllowance}
          detail="added of those allowed"
        />
      </div>

      <Pipeline stages={totals.stages} households={totals.households} guests={totals.guests} />

      <RsvpTrackerClient
        households={data.households}
        activity={data.activity}
        counts={{ ...totals.stages, all: totals.households, split: totals.split, message: totals.withMessage }}
        choiceColumns={activeQuestions
          .filter((q) => q.kind === 'choice')
          .map((q) => ({ id: q.id, question: q.question }))}
      />

      {/* Questions + dietary */}
      <div className="grid items-start gap-6 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="space-y-6 rounded-3xl border border-admin-sand/20 bg-white p-6 sm:p-8">
          <p className="text-sm uppercase tracking-[0.3em] text-admin-green">Question results</p>
          {activeQuestions.length === 0 ? (
            <p className="text-sm text-admin-ink/60">
              No active questions. Add some in{' '}
              <a href="/admin/questions" className="underline transition hover:text-admin-ink">
                Setup → Questions
              </a>
              .
            </p>
          ) : (
            activeQuestions.map((q, i) => (
              <div key={q.id} className={i > 0 ? 'border-t border-admin-sand/15 pt-6' : ''}>
                <QuestionBlock q={q} />
              </div>
            ))
          )}
          {inactiveQuestions.length > 0 && (
            <details className="group border-t border-admin-sand/15 pt-5">
              <summary className="cursor-pointer list-none text-sm font-medium text-admin-ink/60 hover:text-admin-ink">
                <span className="group-open:hidden">
                  Show {inactiveQuestions.length} inactive question{inactiveQuestions.length === 1 ? '' : 's'}
                </span>
                <span className="hidden group-open:inline">Hide inactive questions</span>
              </summary>
              <div className="mt-5 space-y-6">
                {inactiveQuestions.map((q) => (
                  <QuestionBlock key={q.id} q={q} />
                ))}
              </div>
            </details>
          )}
        </div>

        <div className="space-y-4 rounded-3xl border border-admin-sand/20 bg-white p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm uppercase tracking-[0.3em] text-admin-green">Dietary for the caterer</p>
            {dietaryCount > 0 && <CopyTextButton text={dietaryCopyText(data.dietary)} label="Copy list" />}
          </div>
          <p className="text-sm text-admin-ink/60">
            Guests who are coming only. {dietaryCount} of {totals.attending} {dietaryCount === 1 ? 'has a' : 'have'}{' '}
            requirement{dietaryCount === 1 ? '' : 's'}.
          </p>
          {data.dietary.map((g) => (
            <div key={g.label} className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-admin-ink/60">
                {g.label} <span className="tabular-nums text-admin-ink/40">· {g.guests.length}</span>
              </p>
              <ul className="divide-y divide-admin-sand/15">
                {g.guests.map((x) => (
                  <li key={`${x.householdName}-${x.name}`} className="py-2 text-sm">
                    <span className="font-medium text-admin-ink">{x.name}</span>
                    <span className="text-admin-ink/40"> · {x.householdName}</span>
                    {x.detail && <p className="text-admin-ink/60">{x.detail}</p>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>

      {data.excludedTestHouseholds > 0 && (
        <p className="text-center text-xs text-admin-ink/40">
          {data.excludedTestHouseholds} test household{data.excludedTestHouseholds === 1 ? ' is' : 's are'} left out of
          these numbers.
        </p>
      )}
    </div>
  );
}
