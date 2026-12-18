'use client';

import { Fragment, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronUp, MessageSquare, Search, Utensils } from 'lucide-react';
import type { ActivityItem, Stage, TrackerHousehold } from '@/lib/rsvpTracker';
import CopyTextButton from './CopyTextButton';
import { STAGE_META, formatDateTime, formatDay } from './stageMeta';

type Filter = 'all' | Stage | 'split' | 'message';
type SortKey = 'stage' | 'name' | 'invite' | 'replied' | 'opens';

export type ChoiceColumn = { id: string; question: string };

type Counts = Record<Stage, number> & { all: number; split: number; message: number };

const STAGE_RANK: Record<Stage, number> = { opened: 0, sent: 1, not_sent: 2, replied: 3 };

const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'not_sent', label: 'Not sent' },
  { key: 'sent', label: 'Sent, not opened' },
  { key: 'opened', label: 'Opened, no reply' },
  { key: 'replied', label: 'Replied' },
  { key: 'split', label: 'Some not coming' },
  { key: 'message', label: 'Left a message' },
];

const NUDGE_GROUPS: Array<{ stage: Stage; title: string; tone: string }> = [
  { stage: 'not_sent', title: 'Not sent the invitation yet', tone: 'border-admin-sand/30 bg-admin-bone/40' },
  { stage: 'sent', title: 'Sent, not opened', tone: 'border-admin-sand/30 bg-admin-bone/40' },
  { stage: 'opened', title: 'Opened the invite, hasn’t replied', tone: 'border-admin-violet/40 bg-admin-violet/10' },
];

function inviteUrl(slug: string): string {
  return `${window.location.origin}/invite/${slug}`;
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function matchesFilter(h: TrackerHousehold, filter: Filter): boolean {
  if (filter === 'all') return true;
  if (filter === 'split') return h.attending > 0 && h.declined > 0;
  if (filter === 'message') return h.hasMessage;
  return h.stage === filter;
}

function compare(a: TrackerHousehold, b: TrackerHousehold, key: SortKey): number {
  switch (key) {
    case 'name':
      return a.name.localeCompare(b.name);
    case 'invite':
      return (a.invite.firstSentAt ?? '').localeCompare(b.invite.firstSentAt ?? '');
    case 'replied':
      return (a.firstRepliedAt ?? '').localeCompare(b.firstRepliedAt ?? '');
    case 'opens':
      return a.opens.count - b.opens.count;
    default:
      return STAGE_RANK[a.stage] - STAGE_RANK[b.stage];
  }
}

// ─── Cell pieces ──────────────────────────────────────────────────────────────

function SortHeader({
  k,
  sortKey,
  sortAsc,
  onSort,
  children,
}: {
  k: SortKey;
  sortKey: SortKey;
  sortAsc: boolean;
  onSort: (k: SortKey) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={() => onSort(k)}
      className="inline-flex items-center gap-1 uppercase tracking-[0.16em] transition hover:text-admin-ink"
    >
      {children}
      {sortKey === k && (sortAsc ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />)}
    </button>
  );
}

function StagePill({ h }: { h: TrackerHousehold }) {
  if (h.stage !== 'replied') {
    return (
      <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${STAGE_META[h.stage].pill}`}>
        {STAGE_META[h.stage].label}
      </span>
    );
  }
  if (h.attending === 0) {
    return (
      <span className="inline-flex whitespace-nowrap rounded-full bg-admin-persimmon/10 px-2.5 py-1 text-xs font-semibold text-admin-persimmon">
        Not coming
      </span>
    );
  }
  return (
    <span className="inline-flex whitespace-nowrap rounded-full bg-admin-green/10 px-2.5 py-1 text-xs font-semibold text-admin-green">
      {h.attending} coming{h.declined > 0 ? ` · ${h.declined} not` : ''}
    </span>
  );
}

function GuestDots({ h }: { h: TrackerHousehold }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {h.guests.map((g) => {
        const size = g.isChild ? 'h-[18px] w-[18px] text-[9px]' : 'h-6 w-6 text-[10px]';
        const tone =
          g.status === 'attending'
            ? 'bg-admin-green text-admin-bone'
            : g.status === 'declined'
              ? 'bg-admin-persimmon text-admin-ink'
              : 'border-[1.5px] border-dashed border-admin-warning bg-white text-admin-warning';
        const status = g.status === 'attending' ? 'coming' : g.status === 'declined' ? 'not coming' : 'no reply';
        return (
          <span
            key={g.id}
            title={`${g.name}${g.isChild ? ' (child)' : ''}${g.isPlusOne ? ' (plus-one)' : ''}: ${status}`}
            className={`grid shrink-0 place-items-center rounded-full font-bold ${size} ${tone}`}
          >
            {g.firstName.charAt(0).toUpperCase()}
          </span>
        );
      })}
      {Array.from({ length: h.plusOneSlots }, (_, i) => (
        <span
          key={`slot-${i}`}
          title="Plus-one allowed, not added"
          className="grid h-6 w-6 shrink-0 place-items-center rounded-full border-[1.5px] border-dashed border-admin-sand/50 text-[9px] font-semibold text-admin-ink/40"
        >
          +1
        </span>
      ))}
    </div>
  );
}

function channelLabel(channels: string[]): string {
  return channels.map((c) => (c === 'sms' ? 'SMS' : 'email')).join(' + ');
}

function InviteCell({ h }: { h: TrackerHousehold }) {
  if (h.invite.status === 'sent' && h.invite.firstSentAt) {
    return (
      <span className="whitespace-nowrap">
        {formatDay(h.invite.firstSentAt)} <span className="text-admin-ink/45">· {channelLabel(h.invite.channels)}</span>
      </span>
    );
  }
  if (h.invite.status === 'failed') {
    return (
      <span className="inline-flex whitespace-nowrap rounded-full bg-admin-persimmon/10 px-2.5 py-1 text-xs font-semibold text-admin-persimmon">
        Send failed
      </span>
    );
  }
  // A household can still reply without an invitation send: through its Save the
  // Date link (same URL), or an admin entering the RSVP for them.
  return <span className="text-admin-ink/45">Not sent</span>;
}

function RepliedCell({ h }: { h: TrackerHousehold }) {
  if (h.firstRepliedAt) {
    return (
      <span className="whitespace-nowrap">
        {formatDay(h.firstRepliedAt)}
        {h.replyChanges > 0 && <span className="text-admin-ink/45"> · changed {h.replyChanges}×</span>}
      </span>
    );
  }
  if (h.repliedWithoutDate) return <span className="text-admin-ink/45">Date not recorded</span>;
  return <span className="text-admin-ink/30">–</span>;
}

function OpensCell({ h }: { h: TrackerHousehold }) {
  if (h.opens.count === 0) return <span className="text-admin-ink/45">Never</span>;
  return (
    <span className="whitespace-nowrap">
      {h.opens.count}
      {h.opens.isEstimate ? '+' : ''}×
      {h.opens.lastAt && <span className="text-admin-ink/45"> · {formatDay(h.opens.lastAt)}</span>}
    </span>
  );
}

function Flags({ h }: { h: TrackerHousehold }) {
  const dietaryCount = h.guests.filter((g) => g.status === 'attending' && g.dietary).length;
  return (
    <div className="flex items-center gap-1.5">
      <span
        title={dietaryCount > 0 ? `${plural(dietaryCount, 'dietary requirement')}` : 'No dietary requirements'}
        className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs ${
          dietaryCount > 0 ? 'border-admin-warning/40 text-admin-warning' : 'border-admin-sand/30 text-admin-ink/25'
        }`}
      >
        <Utensils className="h-3 w-3" />
        {dietaryCount > 0 ? dietaryCount : ''}
      </span>
      <span
        title={h.hasMessage ? 'Left a message' : 'No message'}
        className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-xs ${
          h.hasMessage ? 'border-admin-green/40 text-admin-green' : 'border-admin-sand/30 text-admin-ink/25'
        }`}
      >
        <MessageSquare className="h-3 w-3" />
      </span>
    </div>
  );
}

// ─── Expanded detail ──────────────────────────────────────────────────────────

function Detail({ h }: { h: TrackerHousehold }) {
  const history: Array<{ at: string; text: string; tone: string }> = [];
  if (h.invite.firstSentAt) {
    history.push({ at: h.invite.firstSentAt, text: `Invitation sent by ${channelLabel(h.invite.channels)}`, tone: 'bg-admin-sand' });
  }
  if (h.opens.firstAt && !h.opens.isEstimate) {
    history.push({ at: h.opens.firstAt, text: 'First opened the invite', tone: 'bg-admin-violet' });
  }
  if (h.opens.lastAt && h.opens.count > 1) {
    history.push({ at: h.opens.lastAt, text: `Last opened the invite (${h.opens.count}${h.opens.isEstimate ? '+' : ''} opens)`, tone: 'bg-admin-violet' });
  }
  if (h.firstRepliedAt) history.push({ at: h.firstRepliedAt, text: 'First replied', tone: 'bg-admin-green' });
  if (h.lastRepliedAt && h.replyChanges > 0) {
    history.push({
      at: h.lastRepliedAt,
      text: `Last changed their reply (${plural(h.replyChanges, 'change')} in total)`,
      tone: 'bg-admin-green',
    });
  }
  history.sort((a, b) => b.at.localeCompare(a.at));

  return (
    <div className="grid gap-3 md:grid-cols-3">
      <div className="space-y-2.5 rounded-2xl border border-admin-sand/25 bg-white p-4">
        <p className="text-[10px] font-semibold uppercase tracking-[0.25em] text-admin-green">Guests</p>
        {h.guests.map((g) => (
          <div key={g.id} className="flex items-start justify-between gap-3 text-sm">
            <div className="min-w-0">
              <p className="font-medium text-admin-ink">
                {g.name}
                {g.isChild && <span className="font-normal text-admin-ink/45"> · child</span>}
                {g.isPlusOne && <span className="font-normal text-admin-ink/45"> · plus-one</span>}
              </p>
              {g.dietary && (
                <p className="text-xs text-admin-warning">
                  {g.dietary}
                  {g.dietaryDetail ? `: ${g.dietaryDetail}` : ''}
                </p>
              )}
            </div>
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${
                g.status === 'attending'
                  ? 'bg-admin-green/10 text-admin-green'
                  : g.status === 'declined'
                    ? 'bg-admin-persimmon/10 text-admin-persimmon'
                    : 'bg-admin-warning-bg text-admin-warning'
              }`}
            >
              {g.status === 'attending' ? 'Coming' : g.status === 'declined' ? 'Not coming' : 'No reply'}
            </span>
          </div>
        ))}
        {h.plusOneSlots > 0 && (
          <p className="text-xs text-admin-ink/50">
            {plural(h.plusOneSlots, 'plus-one')} allowed, not added.
          </p>
        )}
      </div>

      <div className="space-y-2.5 rounded-2xl border border-admin-sand/25 bg-white p-4">
        <p className="text-[10px] font-semibold uppercase tracking-[0.25em] text-admin-green">Their answers</p>
        {h.answers.length === 0 ? (
          <p className="text-sm italic text-admin-ink/45">No answers yet.</p>
        ) : (
          h.answers.map((a) => (
            <div key={a.questionId} className="space-y-0.5">
              <p className="text-xs text-admin-ink/55">{a.question}</p>
              {a.type === 'textarea' ? (
                <blockquote className="whitespace-pre-line border-l-2 border-admin-sand/60 pl-3 text-sm italic leading-relaxed text-admin-ink/75">
                  {a.text}
                </blockquote>
              ) : (
                <p className="text-sm font-medium text-admin-ink">{a.text}</p>
              )}
            </div>
          ))
        )}
      </div>

      <div className="space-y-2.5 rounded-2xl border border-admin-sand/25 bg-white p-4">
        <p className="text-[10px] font-semibold uppercase tracking-[0.25em] text-admin-green">History</p>
        {history.length === 0 ? (
          <p className="text-sm italic text-admin-ink/45">Nothing yet.</p>
        ) : (
          <ul className="space-y-1.5 text-sm">
            {history.map((e) => (
              <li key={`${e.text}-${e.at}`} className="grid grid-cols-[8px_1fr] items-baseline gap-2">
                <span className={`h-2 w-2 rounded-full ${e.tone}`} />
                <span>
                  {e.text} <span className="text-admin-ink/45">· {formatDateTime(e.at)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {h.repliedWithoutDate && <p className="text-xs text-admin-ink/45">Replied before reply dates were recorded.</p>}
        <div className="flex flex-wrap gap-2 pt-1">
          <Link
            href={`/admin/guests/${h.id}/edit`}
            className="rounded-full border border-admin-sand/40 bg-white px-3 py-1.5 text-xs font-medium text-admin-ink/80 transition hover:border-admin-green/40 hover:text-admin-green"
          >
            Edit household
          </Link>
          <a
            href={`/invite/${h.slug}?preview=invitation`}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-full border border-admin-sand/40 bg-white px-3 py-1.5 text-xs font-medium text-admin-ink/80 transition hover:border-admin-green/40 hover:text-admin-green"
          >
            View invite ↗
          </a>
          <CopyTextButton text={() => inviteUrl(h.slug)} label="Copy link" />
        </div>
      </div>
    </div>
  );
}

// ─── Main ─────────────────────────────────────────────────────────────────────

export default function RsvpTrackerClient({
  households,
  activity,
  counts,
  choiceColumns,
}: {
  households: TrackerHousehold[];
  activity: ActivityItem[];
  counts: Counts;
  choiceColumns: ChoiceColumn[];
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [tag, setTag] = useState('');
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('stage');
  const [sortAsc, setSortAsc] = useState(true);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const trackerRef = useRef<HTMLDivElement>(null);

  const allTags = useMemo(() => Array.from(new Set(households.flatMap((h) => h.tags))).sort(), [households]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = households.filter((h) => {
      if (!matchesFilter(h, filter)) return false;
      if (tag && !h.tags.includes(tag)) return false;
      if (!q) return true;
      return (
        h.name.toLowerCase().includes(q) ||
        h.guests.some((g) => g.name.toLowerCase().includes(q)) ||
        h.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
    return filtered.sort((a, b) => {
      const c = compare(a, b, sortKey);
      return (sortAsc ? c : -c) || a.name.localeCompare(b.name);
    });
  }, [households, filter, tag, query, sortKey, sortAsc]);

  function toggle(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function showInTracker(next: Filter, openId?: string) {
    setFilter(next);
    setTag('');
    setQuery('');
    if (openId) setExpanded((current) => new Set(current).add(openId));
    trackerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function sortBy(key: SortKey) {
    if (key === sortKey) setSortAsc((a) => !a);
    else {
      setSortKey(key);
      // Dates and counts read best newest/most first.
      setSortAsc(key === 'stage' || key === 'name');
    }
  }

  const answerFor = (h: TrackerHousehold, questionId: string) =>
    h.answers.find((a) => a.questionId === questionId)?.text ?? null;

  const sortProps = { sortKey, sortAsc, onSort: sortBy };

  const filtersActive = filter !== 'all' || tag !== '' || query.trim() !== '';

  return (
    <>
      {/* Needs a nudge + latest replies */}
      <div className="grid items-start gap-6 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="space-y-4 rounded-3xl border border-admin-sand/20 bg-white p-6">
          <p className="text-sm uppercase tracking-[0.3em] text-admin-green">Needs a nudge</p>
          <div className="space-y-3">
            {NUDGE_GROUPS.map((g) => {
              const members = households.filter((h) => h.stage === g.stage);
              const preview = members.slice(0, 3).map((h) => h.name);
              return (
                <div key={g.stage} className={`rounded-2xl border p-4 ${g.tone}`}>
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="font-semibold text-admin-ink">{g.title}</p>
                      <p className="mt-0.5 text-sm text-admin-ink/60">
                        {members.length === 0
                          ? 'Nobody right now.'
                          : `${preview.join(', ')}${members.length > preview.length ? ` and ${members.length - preview.length} more` : ''}`}
                      </p>
                    </div>
                    <p className="text-3xl font-semibold tabular-nums text-admin-ink">{members.length}</p>
                  </div>
                  {members.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => showInTracker(g.stage)}
                        className="rounded-full bg-admin-green px-3 py-1.5 text-xs font-semibold text-admin-bone transition hover:bg-admin-green/90"
                      >
                        Show in table
                      </button>
                      <CopyTextButton text={() => members.map((h) => h.name).join('\n')} label="Copy names" />
                      <CopyTextButton
                        text={() => members.map((h) => `${h.name}: ${inviteUrl(h.slug)}`).join('\n')}
                        label="Copy invite links"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="space-y-3 rounded-3xl border border-admin-sand/20 bg-white p-6">
          <p className="text-sm uppercase tracking-[0.3em] text-admin-green">Latest replies</p>
          {activity.length === 0 ? (
            <p className="text-sm italic text-admin-ink/50">No replies yet.</p>
          ) : (
            <ul className="divide-y divide-admin-sand/15">
              {activity.map((a) => (
                <li key={`${a.householdId}-${a.at}`}>
                  <button
                    type="button"
                    onClick={() => showInTracker('all', a.householdId)}
                    className="grid w-full grid-cols-[8px_1fr_auto] items-baseline gap-3 py-2.5 text-left text-sm transition hover:text-admin-green"
                  >
                    <span className={`h-2 w-2 rounded-full ${a.isFirst ? 'bg-admin-green' : 'bg-admin-violet'}`} />
                    <span>
                      <span className="font-semibold">{a.householdName}</span>{' '}
                      {a.isFirst ? 'replied' : 'changed their reply'}
                    </span>
                    <span className="whitespace-nowrap text-xs text-admin-ink/45">{formatDay(a.at)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Household tracker */}
      <div ref={trackerRef} className="scroll-mt-20 overflow-hidden rounded-3xl border border-admin-sand/20 bg-white">
        <div className="flex flex-wrap items-center gap-2 border-b border-admin-sand/15 p-4 sm:px-6">
          {FILTERS.map((f) => {
            const n = counts[f.key];
            const on = filter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                aria-pressed={on}
                className={`whitespace-nowrap rounded-full border px-3 py-1.5 text-xs transition ${
                  on
                    ? 'border-admin-green bg-admin-green/10 font-semibold text-admin-green'
                    : 'border-admin-sand/40 bg-white text-admin-ink/65 hover:border-admin-green/40 hover:text-admin-green'
                }`}
              >
                {f.label} <span className={`ml-0.5 tabular-nums ${on ? '' : 'text-admin-ink'}`}>{n}</span>
              </button>
            );
          })}
          <div className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto">
            {allTags.length > 0 && (
              <select
                id="rsvp-tag-filter"
                aria-label="Filter by tag"
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                className="rounded-full border border-admin-sand/40 bg-white px-3 py-1.5 text-xs text-admin-ink/80 outline-none focus:border-admin-green"
              >
                <option value="">All tags</option>
                {allTags.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            )}
            <label className="flex min-w-0 flex-1 items-center gap-2 rounded-full border border-admin-sand/40 bg-white px-3 py-1.5 focus-within:border-admin-green sm:w-56 sm:flex-none">
              <Search className="h-3.5 w-3.5 shrink-0 text-admin-ink/40" />
              <input
                id="rsvp-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search households or guests"
                className="w-full min-w-0 bg-transparent text-xs text-admin-ink outline-none placeholder:text-admin-ink/40"
              />
            </label>
          </div>
        </div>

        {rows.length === 0 ? (
          <div className="space-y-3 p-10 text-center text-sm text-admin-ink/60">
            <p>No households match these filters.</p>
            {filtersActive && (
              <button
                type="button"
                onClick={() => {
                  setFilter('all');
                  setTag('');
                  setQuery('');
                }}
                className="font-medium text-admin-green hover:text-admin-green/80"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-admin-sand/15 text-left text-[10.5px] font-semibold text-admin-ink/45">
                    <th className="px-5 py-3"><SortHeader k="name" {...sortProps}>Household</SortHeader></th>
                    <th className="px-3 py-3 uppercase tracking-[0.16em]">Guests</th>
                    <th className="px-3 py-3"><SortHeader k="stage" {...sortProps}>Stage</SortHeader></th>
                    <th className="px-3 py-3"><SortHeader k="invite" {...sortProps}>Invitation</SortHeader></th>
                    <th className="px-3 py-3"><SortHeader k="replied" {...sortProps}>Replied</SortHeader></th>
                    <th className="px-3 py-3"><SortHeader k="opens" {...sortProps}>Opened</SortHeader></th>
                    {choiceColumns.map((c) => (
                      <th key={c.id} title={c.question} className="max-w-[10rem] truncate px-3 py-3 uppercase tracking-[0.16em]">
                        {c.question}
                      </th>
                    ))}
                    <th className="px-3 py-3 uppercase tracking-[0.16em]">Notes</th>
                    <th className="w-10 px-3 py-3"><span className="sr-only">Expand</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((h) => {
                    const open = expanded.has(h.id);
                    return (
                      <Fragment key={h.id}>
                        <tr
                          onClick={() => toggle(h.id)}
                          className={`cursor-pointer border-b border-admin-sand/10 transition ${
                            open ? 'bg-admin-bone/50' : 'hover:bg-admin-bone/30'
                          }`}
                        >
                          <td className="px-5 py-3 align-middle">
                            <p className="font-semibold text-admin-ink">{h.name}</p>
                            {h.tags.length > 0 && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {h.tags.map((t) => (
                                  <span key={t} className="rounded-full bg-admin-ink/5 px-2 py-0.5 text-[10.5px] text-admin-ink/60">
                                    {t}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3"><GuestDots h={h} /></td>
                          <td className="px-3 py-3"><StagePill h={h} /></td>
                          <td className="px-3 py-3 tabular-nums"><InviteCell h={h} /></td>
                          <td className="px-3 py-3 tabular-nums"><RepliedCell h={h} /></td>
                          <td className="px-3 py-3 tabular-nums"><OpensCell h={h} /></td>
                          {choiceColumns.map((c) => {
                            const answer = answerFor(h, c.id);
                            return (
                              <td key={c.id} className="max-w-[10rem] truncate px-3 py-3" title={answer ?? undefined}>
                                {answer ?? <span className="text-admin-ink/30">–</span>}
                              </td>
                            );
                          })}
                          <td className="px-3 py-3"><Flags h={h} /></td>
                          <td className="px-3 py-3 text-admin-ink/40">
                            <button
                              type="button"
                              aria-expanded={open}
                              aria-label={open ? `Hide details for ${h.name}` : `Show details for ${h.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggle(h.id);
                              }}
                              className="rounded-md p-1 transition hover:bg-admin-ink/5 hover:text-admin-ink"
                            >
                              {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                            </button>
                          </td>
                        </tr>
                        {open && (
                          <tr className="border-b border-admin-sand/15 bg-admin-bone/50">
                            <td colSpan={8 + choiceColumns.length} className="px-5 pb-5 pt-1">
                              <Detail h={h} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Phone and tablet cards */}
            <ul className="divide-y divide-admin-sand/15 lg:hidden">
              {rows.map((h) => {
                const open = expanded.has(h.id);
                return (
                  <li key={h.id} className={open ? 'bg-admin-bone/50' : ''}>
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => toggle(h.id)}
                      className="w-full space-y-2.5 px-4 py-3.5 text-left"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <p className="min-w-0 font-semibold text-admin-ink">{h.name}</p>
                        <StagePill h={h} />
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <GuestDots h={h} />
                        <span className="text-right text-xs text-admin-ink/55">
                          {h.stage === 'replied' ? (
                            h.firstRepliedAt ? `Replied ${formatDay(h.firstRepliedAt)}` : 'Replied'
                          ) : h.stage === 'not_sent' ? (
                            h.invite.status === 'failed' ? 'Send failed' : 'Invitation not sent yet'
                          ) : h.invite.firstSentAt ? (
                            `Sent ${formatDay(h.invite.firstSentAt)}${h.opens.count > 0 ? ` · opened ${h.opens.count}×` : ''}`
                          ) : (
                            `Opened ${h.opens.count}×`
                          )}
                        </span>
                      </div>
                    </button>
                    {open && (
                      <div className="px-4 pb-4">
                        <Detail h={h} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}

        <div className="flex flex-wrap justify-between gap-2 border-t border-admin-sand/15 px-5 py-3 text-xs text-admin-ink/45">
          <span>
            Showing {rows.length} of {households.length} households
          </span>
          <span>Solid dot: coming · red: not coming · dashed: no reply · small: child</span>
        </div>
      </div>
    </>
  );
}
