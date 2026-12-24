'use client';

import { useEffect } from 'react';

// Counts an invite open from the guest's browser, once the page has actually been
// on screen for VISIBLE_MS. Link checkers (carrier scam filters, message
// previews, email scanners) load the page but don't run it like this, so they're
// no longer counted. Loads on the same device within DEDUPE_MS (reloads, coming
// back from Where to stay, reopening the tab) count once.
//
// Renders nothing. Not rendered for admin previews; the API also ignores opens
// while signed in to admin.

const VISIBLE_MS = 2000;
const DEDUPE_MS = 30 * 60 * 1000;

export default function OpenTracker({ slug }: { slug: string }) {
  useEffect(() => {
    const key = `invite-open:${slug}`;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let sent = false;

    const recentlyCounted = () => {
      try {
        const last = Number(window.localStorage.getItem(key));
        return Number.isFinite(last) && Date.now() - last < DEDUPE_MS;
      } catch {
        return false;
      }
    };

    const send = () => {
      if (sent) return;
      sent = true;
      if (recentlyCounted()) return;
      try {
        window.localStorage.setItem(key, String(Date.now()));
      } catch {
        // Private browsing etc.: still count, just without the de-dupe.
      }
      fetch('/api/invite-open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug }),
        keepalive: true,
      }).catch(() => {});
    };

    const schedule = () => {
      clearTimeout(timer);
      if (!sent && document.visibilityState === 'visible') timer = setTimeout(send, VISIBLE_MS);
    };

    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [slug]);

  return null;
}
