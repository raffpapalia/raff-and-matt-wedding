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

// Saves just a household's "Just for You" photo list, so photos are kept the
// moment they're uploaded, reordered or removed on the edit page, without
// waiting for the whole household form to be saved. Photos taken out of the
// list are deleted from storage once the new list is saved (the thank-you photo
// is never touched).
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authCookie = (await cookies()).get(ADMIN_COOKIE_NAME)?.value;
  if (!verifyAdminSession(authCookie)) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json({ message: 'Server not configured for writes: SUPABASE_SERVICE_ROLE_KEY missing' }, { status: 500 });
  }

  const { id } = await params;
  const body = await request.json().catch(() => null);
  if (!body || !Array.isArray(body.personal_photo_urls)) {
    return NextResponse.json({ message: 'personal_photo_urls must be an array' }, { status: 400 });
  }
  const personal_photo_urls = parsePersonalPhotoUrls(JSON.stringify(body.personal_photo_urls));

  const before = await supabaseServer
    .from('households')
    .select('personal_photo_urls,thank_you_photo_url')
    .eq('id', id)
    .single();
  if (before.error || !before.data) {
    return NextResponse.json({ message: 'Household not found' }, { status: 404 });
  }

  const upd = await supabaseServer.from('households').update({ personal_photo_urls }).eq('id', id);
  if (upd.error) {
    console.error('[admin:guests:photos] update error', upd.error);
    return NextResponse.json({ message: 'Failed to save photos' }, { status: 500 });
  }

  const previous: string[] = before.data.personal_photo_urls ?? [];
  const removedPaths = previous
    .filter((url) => !personal_photo_urls.includes(url) && url !== before.data.thank_you_photo_url)
    .filter((url) => url.includes('supabase.co/storage'))
    .map(storagePathFromUrl)
    .filter((path): path is string => Boolean(path));
  if (removedPaths.length > 0) {
    const removeRes = await supabaseServer.storage.from(PHOTO_BUCKET).remove(removedPaths);
    if (removeRes.error) console.error('[admin:guests:photos] failed to delete removed photos', removeRes.error);
  }

  return NextResponse.json({ success: true, personal_photo_urls });
}
