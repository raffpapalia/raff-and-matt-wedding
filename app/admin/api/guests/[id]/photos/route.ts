import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { supabaseServer } from '@/lib/supabase';
import { ADMIN_COOKIE_NAME, verifyAdminSession } from '@/lib/adminAuth';
import { parsePersonalPhotoUrls } from '@/lib/householdPhotos';

const PHOTO_BUCKET = 'household-photos';

function storagePathFromUrl(url: string): string | null {
  const marker = `/storage/v1/object/public/${PHOTO_BUCKET}/`;
  const index = url.indexOf(marker);
  if (index === -1) return null;
  return decodeURIComponent(url.slice(index + marker.length));
}

// Saves a household's photos on their own, so they're kept the moment they're
// uploaded, reordered or removed on the edit page, without waiting for the
// whole household form to be saved. Send either or both of:
//   personal_photo_urls: string[]       the "Just for You" list, in order
//   thank_you_photo_url: string | null  the thank-you photo (null removes it)
// Any photo the household no longer uses afterwards is deleted from storage,
// only once the new values are saved.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authCookie = (await cookies()).get(ADMIN_COOKIE_NAME)?.value;
  if (!verifyAdminSession(authCookie)) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json({ message: 'Server not configured for writes: SUPABASE_SERVICE_ROLE_KEY missing' }, { status: 500 });
  }

  const { id } = await params;
  const body = await request.json().catch(() => null);
  const hasPersonal = body && 'personal_photo_urls' in body;
  const hasThankYou = body && 'thank_you_photo_url' in body;
  if (!hasPersonal && !hasThankYou) {
    return NextResponse.json({ message: 'Nothing to save' }, { status: 400 });
  }

  const update: { personal_photo_urls?: string[]; thank_you_photo_url?: string | null } = {};
  if (hasPersonal) {
    if (!Array.isArray(body.personal_photo_urls)) {
      return NextResponse.json({ message: 'personal_photo_urls must be an array' }, { status: 400 });
    }
    update.personal_photo_urls = parsePersonalPhotoUrls(JSON.stringify(body.personal_photo_urls));
  }
  if (hasThankYou) {
    const value = body.thank_you_photo_url;
    if (value === null || value === '') {
      update.thank_you_photo_url = null;
    } else if (typeof value === 'string' && /^https?:\/\//i.test(value.trim())) {
      update.thank_you_photo_url = value.trim();
    } else {
      return NextResponse.json({ message: 'thank_you_photo_url must be a URL or null' }, { status: 400 });
    }
  }

  const before = await supabaseServer
    .from('households')
    .select('personal_photo_urls,thank_you_photo_url')
    .eq('id', id)
    .single();
  if (before.error || !before.data) {
    return NextResponse.json({ message: 'Household not found' }, { status: 404 });
  }

  const upd = await supabaseServer.from('households').update(update).eq('id', id);
  if (upd.error) {
    console.error('[admin:guests:photos] update error', upd.error);
    return NextResponse.json({ message: 'Failed to save photos' }, { status: 500 });
  }

  const previous = [...(before.data.personal_photo_urls ?? []), before.data.thank_you_photo_url];
  const stillUsed = new Set([
    ...(update.personal_photo_urls ?? before.data.personal_photo_urls ?? []),
    hasThankYou ? update.thank_you_photo_url : before.data.thank_you_photo_url,
  ]);
  const removedPaths = previous
    .filter((url): url is string => typeof url === 'string' && !stillUsed.has(url))
    .filter((url) => url.includes('supabase.co/storage'))
    .map(storagePathFromUrl)
    .filter((path): path is string => Boolean(path));
  if (removedPaths.length > 0) {
    const removeRes = await supabaseServer.storage.from(PHOTO_BUCKET).remove(removedPaths);
    if (removeRes.error) console.error('[admin:guests:photos] failed to delete removed photos', removeRes.error);
  }

  return NextResponse.json({ success: true, ...update });
}
