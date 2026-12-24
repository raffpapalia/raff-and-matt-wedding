'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { CommsSummaryRow, CommsStatus } from './page';
import type { EmailTemplateRow, SmsTemplateRow } from './templates/page';
import type { EmailTemplateKey } from '@/lib/email/renderTemplate';
import type { PhaseName } from '@/lib/supabase';
import { PHASE_LABELS } from '@/lib/email/templateInfo';
import TemplateChooserModal, { CUSTOM_MESSAGE_KEY } from './TemplateChooserModal';
import EmailConfirmModal, { type EmailPreview } from './EmailConfirmModal';
import SmsConfirmModal, { type SmsPreview } from './SmsConfirmModal';
import BothTemplateChooserModal from './BothTemplateChooserModal';
import BothConfirmModal, { type BothPreview } from './BothConfirmModal';

// --- Helpers ---

// "Opened" cell for the viewed phase: how many times and when last, or "Not yet".
// Backfilled counts are minimums, shown as "1+×".
function OpenedSummary({ row }: { row: CommsSummaryRow }) {
  if (row.openCount === 0) return <span className="text-admin-ink/40">Not yet</span>;
  return (
    <span title={row.openCountIsEstimate ? 'Recorded before per-phase tracking: at least this many opens' : undefined}>
      <span className="font-medium text-admin-green">
        {row.openCount}
        {row.openCountIsEstimate ? '+' : ''}×
      </span>
      {row.lastOpenedAt ? <span className="text-admin-ink/50"> · {relativeTime(row.lastOpenedAt)}</span> : null}
    </span>
  );
}

function relativeTime(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} minute${mins !== 1 ? 's' : ''} ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs !== 1 ? 's' : ''} ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days} day${days !== 1 ? 's' : ''} ago`;
  const months = Math.floor(days / 30);
  return `${months} month${months !== 1 ? 's' : ''} ago`;
}

// --- Status badge ---

const STATUS_LABELS: Record<CommsStatus, string> = {
  not_sent: 'Not sent',
  sent: 'Sent',
  failed: 'Failed',
  partial: 'Partial',
};

const STATUS_COLORS: Record<CommsStatus, string> = {
  not_sent: 'bg-admin-ink/5 text-admin-ink/40',
  sent: 'bg-admin-green/10 text-admin-green',
  failed: 'bg-admin-persimmon/10 text-admin-persimmon',
  partial: 'bg-admin-warning-bg text-admin-warning',
};

function StatusBadge({ status }: { status: CommsStatus }) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium uppercase tracking-[0.22em] ${STATUS_COLORS[status]}`}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}

// --- Main component ---

const PAGE_SIZE = 20;
type FilterTab = 'all' | 'not_sent' | 'sent' | 'sent_not_opened' | 'failed' | 'awaiting_rsvp';
type Channel = 'email' | 'sms';

type ChooserTarget = {
  ids: string[];
  title: string;
  loadingKey: string;
  defaultMode: 'all' | 'not_yet_sent';
  channel: Channel;
};

type BothChooserTarget = {
  ids: string[];
  title: string;
  loadingKey: string;
};

export default function CommsClient({
  rows,
  templates,
  smsTemplates,
  currentPhase,
  viewPhase,
  defaultTemplateKey,
  defaultSmsTemplateKey,
}: {
  rows: CommsSummaryRow[];
  templates: EmailTemplateRow[];
  smsTemplates: SmsTemplateRow[];
  currentPhase: PhaseName;
  // The phase the statuses and opens are for (the picker on the page). Sending
  // always uses currentPhase.
  viewPhase: PhaseName;
  defaultTemplateKey: EmailTemplateKey | null;
  defaultSmsTemplateKey: EmailTemplateKey | null;
}) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<FilterTab>('all');
  const [tagFilter, setTagFilter] = useState('');
  const [page, setPage] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [sendError, setSendError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [chooserTarget, setChooserTarget] = useState<ChooserTarget | null>(null);
  const [emailConfirm, setEmailConfirm] = useState<{
    ids: string[];
    title: string;
    preview: EmailPreview;
    templateKey: EmailTemplateKey;
  } | null>(null);
  const [smsConfirm, setSmsConfirm] = useState<{
    ids: string[];
    title: string;
    preview: SmsPreview;
    templateKey: EmailTemplateKey;
  } | null>(null);
  const [previewLoadingId, setPreviewLoadingId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const [bothChooserTarget, setBothChooserTarget] = useState<BothChooserTarget | null>(null);
  const [bothConfirm, setBothConfirm] = useState<{
    ids: string[];
    title: string;
    preview: BothPreview;
    emailKey: EmailTemplateKey;
    smsKey: EmailTemplateKey;
  } | null>(null);
  const [bothSending, setBothSending] = useState(false);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    rows.forEach((r) => r.tags.forEach((t) => set.add(t)));
    return [...set].sort();
  }, [rows]);

  const tabCounts = useMemo(
    () => ({
      all: rows.length,
      not_sent: rows.filter((r) => r.smsStatus === 'not_sent' && r.emailStatus === 'not_sent').length,
      sent: rows.filter((r) => r.smsStatus === 'sent' || r.emailStatus === 'sent').length,
      sent_not_opened: rows.filter((r) => (r.smsStatus === 'sent' || r.emailStatus === 'sent') && !r.linkOpened).length,
      failed: rows.filter((r) => r.smsStatus === 'failed' || r.emailStatus === 'failed').length,
      awaiting_rsvp: rows.filter((r) => r.lastContacted !== null && r.hasPendingRsvp).length,
    }),
    [rows]
  );

  const unsentIds = useMemo(
    () => rows.filter((r) => r.smsStatus === 'not_sent' && r.emailStatus === 'not_sent').map((r) => r.id),
    [rows]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    // Phone numbers are matched on digits only, so "0412 345" finds "+61412345678"-style
    // numbers once the leading 0 / +61 is ignored.
    const qRawDigits = q.replace(/\D/g, '');
    const qDigits = qRawDigits.length >= 4 ? qRawDigits.replace(/^(61|0)/, '') : '';
    const matchesQuery = (row: CommsSummaryRow) =>
      row.name.toLowerCase().includes(q) ||
      row.tags.some((t) => t.toLowerCase().includes(q)) ||
      row.guests.some(
        (g) =>
          `${g.first_name ?? ''} ${g.last_name ?? ''}`.toLowerCase().includes(q) ||
          (g.email ?? '').toLowerCase().includes(q) ||
          (qDigits !== '' && (g.mobile ?? '').replace(/\D/g, '').includes(qDigits))
      );
    return rows.filter((row) => {
      if (q && !matchesQuery(row)) return false;
      if (tagFilter && !row.tags.includes(tagFilter)) return false;
      if (tab === 'not_sent') return row.smsStatus === 'not_sent' && row.emailStatus === 'not_sent';
      if (tab === 'sent') return row.smsStatus === 'sent' || row.emailStatus === 'sent';
      if (tab === 'sent_not_opened') return (row.smsStatus === 'sent' || row.emailStatus === 'sent') && !row.linkOpened;
      if (tab === 'failed') return row.smsStatus === 'failed' || row.emailStatus === 'failed';
      if (tab === 'awaiting_rsvp') return row.lastContacted !== null && row.hasPendingRsvp;
      return true;
    });
  }, [rows, query, tab, tagFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    if (selectedIds.size === pageRows.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(pageRows.map((r) => r.id)));
    }
  }

  function openChooser(
    ids: string[],
    title: string,
    loadingKey: string,
    defaultMode: 'all' | 'not_yet_sent',
    channel: Channel
  ) {
    if (ids.length === 0) return;
    setSendError(null);
    setChooserTarget({ ids, title, loadingKey, defaultMode, channel });
  }

  // Bulk sends don't offer the "write a custom message" option (allowCustom is left
  // off on both choosers below), so this key is never actually reached here.
  async function handleChooseTemplate(key: EmailTemplateKey | typeof CUSTOM_MESSAGE_KEY) {
    if (key === CUSTOM_MESSAGE_KEY) return;
    if (!chooserTarget) return;
    const { ids, title, loadingKey, defaultMode, channel } = chooserTarget;
    setChooserTarget(null);
    if (channel === 'email') {
      await checkAndSendEmail(ids, title, loadingKey, defaultMode === 'not_yet_sent' ? 'not_yet_emailed' : 'all', key);
    } else {
      await checkAndSendSms(ids, title, loadingKey, defaultMode === 'not_yet_sent' ? 'not_yet_texted' : 'all', key);
    }
  }

  async function checkAndSendEmail(
    ids: string[],
    title: string,
    loadingKey: string,
    fastPathMode: 'all' | 'not_yet_emailed',
    templateKey: EmailTemplateKey
  ) {
    setSendError(null);
    setPreviewLoadingId(loadingKey);
    try {
      const url =
        ids.length === 1
          ? `/admin/api/send-email/preview?household_id=${ids[0]}`
          : `/admin/api/send-email/preview?household_ids=${ids.join(',')}`;
      const res = await fetch(url);
      const data = await res.json();

      if (!res.ok) {
        setSendError(data.error ?? 'Failed to check send status');
        return;
      }

      if (data.alreadyEmailed === 0) {
        await sendEmailForIds(ids, fastPathMode, title, templateKey);
      } else {
        setEmailConfirm({
          ids,
          title,
          preview: { phase: data.phase, total: data.total, alreadyEmailed: data.alreadyEmailed, notYetEmailed: data.notYetEmailed },
          templateKey,
        });
      }
    } catch {
      setSendError('Network error');
    } finally {
      setPreviewLoadingId(null);
    }
  }

  async function checkAndSendSms(
    ids: string[],
    title: string,
    loadingKey: string,
    fastPathMode: 'all' | 'not_yet_texted',
    templateKey: EmailTemplateKey
  ) {
    setSendError(null);
    setPreviewLoadingId(loadingKey);
    try {
      const url =
        ids.length === 1
          ? `/admin/api/send-sms/preview?household_id=${ids[0]}`
          : `/admin/api/send-sms/preview?household_ids=${ids.join(',')}`;
      const res = await fetch(url);
      const data = await res.json();

      if (!res.ok) {
        setSendError(data.error ?? 'Failed to check send status');
        return;
      }

      if (data.alreadyTexted === 0) {
        await sendSmsForIds(ids, fastPathMode, title, templateKey);
      } else {
        setSmsConfirm({
          ids,
          title,
          preview: { phase: data.phase, total: data.total, alreadyTexted: data.alreadyTexted, notYetTexted: data.notYetTexted },
          templateKey,
        });
      }
    } catch {
      setSendError('Network error');
    } finally {
      setPreviewLoadingId(null);
    }
  }

  async function sendEmailForIds(ids: string[], mode: 'all' | 'not_yet_emailed', title: string, templateKey: EmailTemplateKey) {
    setSending(true);
    setSendError(null);
    try {
      const res = await fetch('/admin/api/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          ids.length === 1
            ? { household_id: ids[0], mode, template: templateKey }
            : { household_ids: ids, mode, template: templateKey }
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        setSendError(data.error ?? 'Failed to send email');
        return;
      }
      setEmailConfirm(null);
      setSelectedIds(new Set());
      setFeedback(
        `Sent ${data.sent} of ${data.total} email${data.total !== 1 ? 's' : ''} to ${title}${
          data.failed ? ` (${data.failed} failed)` : ''
        }.`
      );
      router.refresh();
    } catch {
      setSendError('Network error');
    } finally {
      setSending(false);
    }
  }

  async function sendSmsForIds(ids: string[], mode: 'all' | 'not_yet_texted', title: string, templateKey: EmailTemplateKey) {
    setSending(true);
    setSendError(null);
    try {
      const res = await fetch('/admin/api/send-sms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          ids.length === 1
            ? { household_id: ids[0], mode, template: templateKey }
            : { household_ids: ids, mode, template: templateKey }
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        setSendError(data.error ?? 'Failed to send SMS');
        return;
      }
      setSmsConfirm(null);
      setSelectedIds(new Set());
      setFeedback(
        `Sent ${data.sent} of ${data.total} SMS to ${title}${
          data.failed || data.skipped ? ` (${data.failed} failed, ${data.skipped} skipped)` : ''
        }.`
      );
      router.refresh();
    } catch {
      setSendError('Network error');
    } finally {
      setSending(false);
    }
  }

  function openBothChooser(ids: string[], title: string, loadingKey: string) {
    if (ids.length === 0) return;
    setSendError(null);
    setBothChooserTarget({ ids, title, loadingKey });
  }

  async function handleChooseBothTemplates(emailKey: EmailTemplateKey, smsKey: EmailTemplateKey) {
    if (!bothChooserTarget) return;
    const { ids, title, loadingKey } = bothChooserTarget;
    setBothChooserTarget(null);
    setSendError(null);
    setPreviewLoadingId(loadingKey);
    try {
      const url =
        ids.length === 1
          ? `/admin/api/send-both/preview?household_id=${ids[0]}`
          : `/admin/api/send-both/preview?household_ids=${ids.join(',')}`;
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) {
        setSendError(data.error ?? 'Failed to check send status');
        return;
      }
      setBothConfirm({ ids, title, preview: data, emailKey, smsKey });
    } catch {
      setSendError('Network error');
    } finally {
      setPreviewLoadingId(null);
    }
  }

  async function sendBoth() {
    if (!bothConfirm) return;
    const { ids, title, emailKey, smsKey } = bothConfirm;
    setBothSending(true);
    setSendError(null);
    try {
      const res = await fetch('/admin/api/send-both', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          ids.length === 1
            ? { household_id: ids[0], email_template: emailKey, sms_template: smsKey }
            : { household_ids: ids, email_template: emailKey, sms_template: smsKey }
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        setSendError(data.error ?? 'Failed to send');
        return;
      }
      setBothConfirm(null);
      setSelectedIds(new Set());
      setFeedback(
        `Sent to ${title}: ${data.email.sent}/${data.email.total} emails, ${data.sms.sent}/${data.sms.total} SMS${
          data.email.failed || data.sms.failed ? ` (${data.email.failed + data.sms.failed} failed)` : ''
        }.`
      );
      router.refresh();
    } catch {
      setSendError('Network error');
    } finally {
      setBothSending(false);
    }
  }

  const tabLabels: Record<FilterTab, string> = {
    all: 'All',
    not_sent: 'Not sent',
    sent: 'Sent',
    sent_not_opened: 'Sent Not Opened',
    failed: 'Failed',
    awaiting_rsvp: 'Awaiting RSVP',
  };

  return (
    <>
      {chooserTarget && chooserTarget.channel === 'email' && (
        <TemplateChooserModal
          templates={templates}
          defaultKey={defaultTemplateKey}
          heading={`Send email to ${chooserTarget.title}`}
          recipientSummary={`Current phase: ${PHASE_LABELS[currentPhase]}`}
          onCancel={() => setChooserTarget(null)}
          onConfirm={handleChooseTemplate}
        />
      )}

      {chooserTarget && chooserTarget.channel === 'sms' && (
        <TemplateChooserModal
          templates={smsTemplates}
          defaultKey={defaultSmsTemplateKey}
          heading={`Send SMS to ${chooserTarget.title}`}
          recipientSummary={`Current phase: ${PHASE_LABELS[currentPhase]}`}
          emptyMessage="No active SMS templates. Activate one on the Templates page first."
          onCancel={() => setChooserTarget(null)}
          onConfirm={handleChooseTemplate}
        />
      )}

      {bothChooserTarget && (
        <BothTemplateChooserModal
          emailTemplates={templates}
          smsTemplates={smsTemplates}
          defaultEmailKey={defaultTemplateKey}
          defaultSmsKey={defaultSmsTemplateKey}
          heading={`Send to ${bothChooserTarget.title}`}
          recipientSummary={`Current phase: ${PHASE_LABELS[currentPhase]}`}
          onCancel={() => setBothChooserTarget(null)}
          onConfirm={handleChooseBothTemplates}
        />
      )}

      {emailConfirm && (
        <EmailConfirmModal
          title={emailConfirm.title}
          templateKey={emailConfirm.templateKey}
          preview={emailConfirm.preview}
          sending={sending}
          onSendAll={() => sendEmailForIds(emailConfirm.ids, 'all', emailConfirm.title, emailConfirm.templateKey)}
          onSendNotYetEmailed={() =>
            sendEmailForIds(emailConfirm.ids, 'not_yet_emailed', emailConfirm.title, emailConfirm.templateKey)
          }
          onCancel={() => setEmailConfirm(null)}
        />
      )}

      {smsConfirm && (
        <SmsConfirmModal
          title={smsConfirm.title}
          templateKey={smsConfirm.templateKey}
          preview={smsConfirm.preview}
          sending={sending}
          onSendAll={() => sendSmsForIds(smsConfirm.ids, 'all', smsConfirm.title, smsConfirm.templateKey)}
          onSendNotYetTexted={() =>
            sendSmsForIds(smsConfirm.ids, 'not_yet_texted', smsConfirm.title, smsConfirm.templateKey)
          }
          onCancel={() => setSmsConfirm(null)}
        />
      )}

      {bothConfirm && (
        <BothConfirmModal
          title={bothConfirm.title}
          emailTemplateKey={bothConfirm.emailKey}
          smsTemplateKey={bothConfirm.smsKey}
          preview={bothConfirm.preview}
          sending={bothSending}
          onSend={sendBoth}
          onCancel={() => setBothConfirm(null)}
        />
      )}

      <div className="space-y-6 rounded-[2rem] border border-admin-sand/20 bg-white p-6">
        {feedback && (
          <div className="rounded-2xl bg-admin-green/10 px-4 py-3 text-sm text-admin-green">
            {feedback}
          </div>
        )}
        {sendError && (
          <div className="rounded-2xl bg-admin-persimmon/10 px-4 py-3 text-sm text-admin-persimmon">{sendError}</div>
        )}

        {/* Header row */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-sm uppercase tracking-[0.35em] text-admin-green">Household roster</p>
            <h2 className="mt-3 text-2xl font-semibold text-admin-ink">All households</h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <input
              value={query}
              onChange={(e) => { setQuery(e.target.value); setPage(0); }}
              placeholder="Search households, guests, or tags…"
              aria-label="Search households, guests, tags, emails or mobiles"
              className="w-full rounded-3xl border border-admin-sand/40 bg-white px-4 py-2 text-sm text-admin-ink outline-none transition focus:border-admin-green sm:w-56"
            />
            {allTags.length > 0 && (
              <select
                value={tagFilter}
                onChange={(e) => { setTagFilter(e.target.value); setPage(0); }}
                className="rounded-3xl border border-admin-sand/40 bg-white px-4 py-2 text-sm text-admin-ink outline-none"
              >
                <option value="">All tags</option>
                {allTags.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Tabs — single scrollable row on phones, wrapping row from sm up */}
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 sm:mx-0 sm:flex-wrap sm:gap-3 sm:overflow-visible sm:px-0 sm:pb-0">
          {(['all', 'not_sent', 'sent', 'sent_not_opened', 'failed', 'awaiting_rsvp'] as FilterTab[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => { setTab(key); setPage(0); }}
              className={`shrink-0 whitespace-nowrap rounded-full border px-4 py-2 text-sm font-semibold transition ${
                key === 'awaiting_rsvp'
                  ? tab === key
                    ? 'border-admin-warning bg-admin-warning-bg text-admin-warning'
                    : 'border-admin-warning/40 bg-admin-warning-bg/40 text-admin-warning/80 hover:border-admin-warning hover:text-admin-warning'
                  : tab === key
                    ? 'border-admin-green bg-admin-green/10 text-admin-green'
                    : 'border-admin-sand/30 bg-admin-bone/40 text-admin-ink/70 hover:border-admin-green/40 hover:text-admin-green'
              }`}
            >
              {tabLabels[key]} ({tabCounts[key]})
            </button>
          ))}
        </div>

        {/* Bulk actions */}
        {selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-admin-warning/30 bg-admin-warning-bg px-5 py-4">
            <span className="text-sm text-admin-warning">{selectedIds.size} selected</span>
            <button
              type="button"
              onClick={() =>
                openChooser(
                  [...selectedIds],
                  `${selectedIds.size} selected household${selectedIds.size !== 1 ? 's' : ''}`,
                  'bulk-selected-sms',
                  'all',
                  'sms'
                )
              }
              disabled={previewLoadingId === 'bulk-selected-sms' || sending}
              className="rounded-full border border-admin-violet/40 bg-admin-violet/15 px-4 py-2 text-sm text-admin-ink/80 transition hover:bg-admin-violet/25 disabled:opacity-50"
            >
              {previewLoadingId === 'bulk-selected-sms' ? 'Checking…' : 'Send SMS'}
            </button>
            <button
              type="button"
              onClick={() =>
                openChooser(
                  [...selectedIds],
                  `${selectedIds.size} selected household${selectedIds.size !== 1 ? 's' : ''}`,
                  'bulk-selected',
                  'all',
                  'email'
                )
              }
              disabled={previewLoadingId === 'bulk-selected' || sending}
              className="rounded-full border border-admin-sand/50 bg-admin-sand/15 px-4 py-2 text-sm text-admin-ink/80 transition hover:bg-admin-sand/25 disabled:opacity-50"
            >
              {previewLoadingId === 'bulk-selected' ? 'Checking…' : 'Send Email'}
            </button>
            <button
              type="button"
              onClick={() =>
                openBothChooser(
                  [...selectedIds],
                  `${selectedIds.size} selected household${selectedIds.size !== 1 ? 's' : ''}`,
                  'bulk-selected-both'
                )
              }
              disabled={previewLoadingId === 'bulk-selected-both' || bothSending}
              className="rounded-full bg-admin-green px-4 py-2 text-sm font-semibold text-admin-bone transition hover:bg-admin-green/90 disabled:opacity-50"
            >
              {previewLoadingId === 'bulk-selected-both' ? 'Checking…' : 'Send Both'}
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="ml-auto text-sm text-admin-ink/60 transition hover:text-admin-ink"
            >
              Clear
            </button>
          </div>
        )}

        {/* Global bulk actions */}
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() =>
              openChooser(
                rows.map((r) => r.id),
                `all ${rows.length} household${rows.length !== 1 ? 's' : ''}`,
                'bulk-all',
                'all',
                'email'
              )
            }
            disabled={previewLoadingId === 'bulk-all' || sending || rows.length === 0}
            className="rounded-full border-admin-sand/40 bg-white px-4 py-2 text-sm text-admin-ink/80 transition hover:border-admin-green/40 hover:text-admin-green disabled:opacity-50"
          >
            {previewLoadingId === 'bulk-all' ? 'Checking…' : `Email all (${rows.length})`}
          </button>
          <button
            type="button"
            onClick={() =>
              openChooser(
                unsentIds,
                `${unsentIds.length} unsent household${unsentIds.length !== 1 ? 's' : ''}`,
                'bulk-unsent',
                'not_yet_sent',
                'email'
              )
            }
            // "Unsent" is worked out for the viewed phase, so it only lines up with what
            // would be sent when viewing the live phase.
            disabled={previewLoadingId === 'bulk-unsent' || sending || unsentIds.length === 0 || viewPhase !== currentPhase}
            title={viewPhase !== currentPhase ? 'Switch back to the live phase to send to unsent households' : undefined}
            className="rounded-full border-admin-sand/40 bg-white px-4 py-2 text-sm text-admin-ink/80 transition hover:border-admin-green/40 hover:text-admin-green disabled:opacity-50"
          >
            {previewLoadingId === 'bulk-unsent' ? 'Checking…' : `Email unsent only (${tabCounts.not_sent})`}
          </button>
        </div>

        {/* Mobile cards (md- gets the table) */}
        <div className="space-y-3 md:hidden">
          {pageRows.length === 0 ? (
            <p className="py-8 text-center text-sm text-admin-ink/60">No households match this filter.</p>
          ) : (
            pageRows.map((row) => (
              <div key={row.id} className="rounded-2xl border border-admin-sand/25 bg-white p-4">
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={selectedIds.has(row.id)}
                    onChange={() => toggleSelect(row.id)}
                    className="mt-1 h-5 w-5 rounded border-admin-sand/60 bg-white accent-admin-green"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-admin-ink">{row.name}</p>
                    <p className="mt-0.5 text-xs text-admin-ink/55">
                      {row.guestCount} guest{row.guestCount === 1 ? '' : 's'} · {row.smsReadyCount} SMS · {row.emailReadyCount} email
                      {' · '}
                      {row.lastContacted ? relativeTime(row.lastContacted) : 'never contacted'}
                    </p>
                    <p className="mt-0.5 text-xs text-admin-ink/55">
                      Opened: <OpenedSummary row={row} />
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span className="text-admin-ink/45">SMS</span>
                      <StatusBadge status={row.smsStatus} />
                      <span className="ml-2 text-admin-ink/45">Email</span>
                      <StatusBadge status={row.emailStatus} />
                    </div>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => router.push(`/admin/comms/${row.id}`)}
                    className="min-h-[40px] rounded-xl border border-admin-sand/40 bg-white text-xs font-semibold text-admin-ink/80"
                  >
                    View
                  </button>
                  <button
                    type="button"
                    onClick={() => openChooser([row.id], row.name, `${row.id}-sms`, 'all', 'sms')}
                    disabled={previewLoadingId === `${row.id}-sms` || sending}
                    className="min-h-[40px] rounded-xl border border-admin-violet/40 bg-admin-violet/15 text-xs font-semibold text-admin-ink/80 disabled:opacity-50"
                  >
                    {previewLoadingId === `${row.id}-sms` ? '…' : 'SMS'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openChooser([row.id], row.name, row.id, 'all', 'email')}
                    disabled={previewLoadingId === row.id || sending}
                    className="min-h-[40px] rounded-xl border border-admin-sand/50 bg-admin-sand/15 text-xs font-semibold text-admin-ink/80 disabled:opacity-50"
                  >
                    {previewLoadingId === row.id ? '…' : 'Email'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openBothChooser([row.id], row.name, `${row.id}-both`)}
                    disabled={previewLoadingId === `${row.id}-both` || bothSending}
                    className="min-h-[40px] rounded-xl bg-admin-green text-xs font-semibold text-admin-bone disabled:opacity-50"
                  >
                    {previewLoadingId === `${row.id}-both` ? '…' : 'Both'}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Table */}
        <div className="hidden overflow-x-auto md:block">
          <table className="min-w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-[0.35em] text-admin-ink/50">
                <th className="px-4 py-3">
                  <input
                    type="checkbox"
                    checked={pageRows.length > 0 && selectedIds.size === pageRows.length}
                    onChange={toggleAll}
                    className="h-4 w-4 rounded border-admin-sand/60 bg-white accent-admin-green"
                  />
                </th>
                <th className="px-4 py-3">Household</th>
                <th className="px-4 py-3">Guests</th>
                <th className="px-4 py-3">SMS</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Last contacted</th>
                <th className="px-4 py-3">Opened</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-sm text-admin-ink/60">
                    No households match this filter.
                  </td>
                </tr>
              ) : (
                pageRows.map((row) => (
                  <tr key={row.id} className="border-t border-admin-sand/10 hover:bg-admin-bone/40">
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(row.id)}
                        onChange={() => toggleSelect(row.id)}
                        className="h-4 w-4 rounded border-admin-sand/60 bg-white accent-admin-green"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-admin-ink">{row.name}</div>
                      {row.tags.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {row.tags.slice(0, 3).map((tag) => (
                            <span
                              key={tag}
                              className="rounded-full bg-admin-ink/5 px-2 py-0.5 text-[10px] text-admin-ink/70"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-admin-ink/70">
                      <div>{row.guestCount} total</div>
                      <div className="text-[11px] text-admin-ink/50">
                        {row.smsReadyCount} SMS · {row.emailReadyCount} email
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={row.smsStatus} />
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={row.emailStatus} />
                    </td>
                    <td className="px-4 py-3 text-xs text-admin-ink/60">
                      {row.lastContacted ? (
                        relativeTime(row.lastContacted)
                      ) : (
                        <span className="text-admin-ink/40">Never</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-admin-ink/60">
                      <OpenedSummary row={row} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => router.push(`/admin/comms/${row.id}`)}
                          className="rounded-2xl border border-admin-sand/40 bg-white px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-admin-ink/80 transition hover:border-admin-green/40 hover:bg-admin-green/10"
                        >
                          View
                        </button>
                        <button
                          type="button"
                          onClick={() => openChooser([row.id], row.name, `${row.id}-sms`, 'all', 'sms')}
                          disabled={previewLoadingId === `${row.id}-sms` || sending}
                          className="rounded-2xl border border-admin-violet/40 bg-admin-violet/15 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-admin-ink/80 transition hover:bg-admin-violet/25 disabled:opacity-50"
                        >
                          {previewLoadingId === `${row.id}-sms` ? '…' : 'SMS'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openChooser([row.id], row.name, row.id, 'all', 'email')}
                          disabled={previewLoadingId === row.id || sending}
                          className="rounded-2xl border border-admin-sand/50 bg-admin-sand/15 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-admin-ink/80 transition hover:bg-admin-sand/25 disabled:opacity-50"
                        >
                          {previewLoadingId === row.id ? '…' : 'Email'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openBothChooser([row.id], row.name, `${row.id}-both`)}
                          disabled={previewLoadingId === `${row.id}-both` || bothSending}
                          className="rounded-2xl bg-admin-green px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-admin-bone transition hover:bg-admin-green/90 disabled:opacity-50"
                        >
                          {previewLoadingId === `${row.id}-both` ? '…' : 'Both'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-admin-sand/20 pt-4 text-sm text-admin-ink/70">
            <p>
              Showing <span className="font-semibold text-admin-ink">{pageRows.length}</span> of{' '}
              <span className="font-semibold text-admin-ink">{filtered.length}</span> households
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(p - 1, 0))}
                className="rounded-2xl border border-admin-sand/40 bg-white px-4 py-2 text-sm text-admin-ink/80 transition hover:border-admin-green/40 hover:text-admin-green disabled:cursor-not-allowed disabled:opacity-50"
              >
                Previous
              </button>
              <span className="text-admin-ink/60">
                Page {page + 1} of {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages - 1}
                onClick={() => setPage((p) => Math.min(p + 1, totalPages - 1))}
                className="rounded-2xl border border-admin-sand/40 bg-white px-4 py-2 text-sm text-admin-ink/80 transition hover:border-admin-green/40 hover:text-admin-green disabled:cursor-not-allowed disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
