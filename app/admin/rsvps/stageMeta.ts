import type { Stage } from '@/lib/rsvpTracker';

// Labels and colours for the invitation pipeline stages, shared by the server
// page (pipeline bar) and the client table (filters, pills).
export const STAGE_META: Record<Stage, { label: string; bar: string; pill: string }> = {
  replied: { label: 'Replied', bar: 'bg-admin-green', pill: 'bg-admin-green/10 text-admin-green' },
  opened: { label: 'Opened, no reply', bar: 'bg-admin-violet', pill: 'bg-admin-violet/20 text-admin-ink' },
  sent: { label: 'Sent, not opened', bar: 'bg-admin-sand', pill: 'bg-admin-sand/20 text-admin-ink' },
  not_sent: { label: 'Not sent yet', bar: 'bg-admin-warning-bg', pill: 'bg-admin-warning-bg text-admin-warning' },
};

const TZ = 'Australia/Melbourne';

export function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: TZ });
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: TZ });
  const time = d
    .toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: TZ })
    .replace(/\s/g, '')
    .toLowerCase();
  return `${day}, ${time}`;
}
