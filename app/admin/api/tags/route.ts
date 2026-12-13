import { NextResponse } from 'next/server';
import { supabaseServer } from '@/lib/supabase';
import { isAdminAuthenticated } from '@/lib/adminAuth';

export async function GET() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const { data, error } = await supabaseServer.from('guest_tags').select('tag');
    if (error) {
      console.error('[admin:tags] fetch tags error', error);
      return NextResponse.json([], { status: 200 });
    }
    const tags = Array.isArray(data)
      ? Array.from(new Set(data.map((r: { tag: string | null }) => r.tag).filter(Boolean)))
      : [];
    return NextResponse.json(tags);
  } catch (err) {
    console.error('[admin:tags] unexpected error', err);
    return NextResponse.json([], { status: 200 });
  }
}
