import { permanentRedirect } from 'next/navigation';

// Responses became the RSVP tracker (Dec 2026). Old links and bookmarks land there.
export default function AdminResponsesRedirect() {
  permanentRedirect('/admin/rsvps');
}
