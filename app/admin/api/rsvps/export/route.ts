import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { ADMIN_COOKIE_NAME, verifyAdminSession } from '@/lib/adminAuth';
import { getRsvpTrackerData, type Stage } from '@/lib/rsvpTracker';

// RSVP tracker export: one row per guest, with the household's invitation and
// reply details and a column per question (answers are per household, so every
// guest in a household shows the same answers).

async function requireAuth() {
  const authCookie = (await cookies()).get(ADMIN_COOKIE_NAME)?.value;
  return verifyAdminSession(authCookie);
}

function escapeCSV(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function row(cells: string[]): string {
  return cells.map(escapeCSV).join(',');
}

// "2026-12-14 21:43", Melbourne time.
function formatDateTime(iso: string | null): string {
  if (!iso) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Melbourne',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
}

const STAGE_LABEL: Record<Stage, string> = {
  not_sent: 'Not sent yet',
  sent: 'Sent, not opened',
  opened: 'Opened, no reply',
  replied: 'Replied',
};

const RSVP_LABEL = { attending: 'Coming', declined: 'Not coming', pending: 'No reply' } as const;

export async function GET() {
  if (!(await requireAuth())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const data = await getRsvpTrackerData();
  // Active questions, plus any inactive ones that still have answers.
  const questions = data.questions.filter(
    (q) => q.isActive || data.households.some((h) => h.answers.some((a) => a.questionId === q.id))
  );

  const lines = [
    row([
      'Household',
      'Tags',
      'Guest',
      'Child',
      'Plus-one',
      'RSVP',
      'Dietary',
      'Dietary detail',
      'Stage',
      'Invitation sent',
      'Invitation sent by',
      'First replied',
      'Last replied',
      'Reply changes',
      'Invite opens',
      'Last opened',
      ...questions.map((q) => q.question),
    ]),
  ];

  const households = [...data.households].sort((a, b) => a.name.localeCompare(b.name));
  for (const h of households) {
    const answers = questions.map((q) => h.answers.find((a) => a.questionId === q.id)?.text ?? '');
    const inviteStatus =
      h.invite.status === 'sent' ? formatDateTime(h.invite.firstSentAt) : h.invite.status === 'failed' ? 'Send failed' : '';
    for (const g of h.guests) {
      lines.push(
        row([
          h.name,
          h.tags.join('; '),
          g.name,
          g.isChild ? 'Yes' : '',
          g.isPlusOne ? 'Yes' : '',
          RSVP_LABEL[g.status],
          g.dietary ?? '',
          g.dietaryDetail ?? '',
          STAGE_LABEL[h.stage],
          inviteStatus,
          h.invite.channels.map((c) => (c === 'sms' ? 'SMS' : 'Email')).join(' + '),
          formatDateTime(h.firstRepliedAt),
          formatDateTime(h.lastRepliedAt),
          h.replyChanges > 0 ? String(h.replyChanges) : '',
          h.opens.count > 0 ? `${h.opens.count}${h.opens.isEstimate ? '+' : ''}` : '',
          formatDateTime(h.opens.lastAt),
          ...answers,
        ])
      );
    }
  }

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(new Date());
  return new NextResponse(`﻿${lines.join('\r\n')}`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="rsvps-${today}.csv"`,
    },
  });
}
