import { notFound } from 'next/navigation';
import { supabaseServer, getSettings, type Household } from '@/lib/supabase';
import { isAdminAuthenticated } from '@/lib/adminAuth';
import { householdRef } from '@/lib/registry/beneficiaryRef';
import { findUnfinishedCart } from '@/lib/registry/unfinished';
import '../v4/registry.css';
import RegistryClient, {
  type CatalogFund,
  type CatalogItem,
  type SavedCart,
  type Selection,
} from './RegistryClient';

// Lives under app/invite/[slug]/ so it inherits that layout's font variables,
// the .mr-v4 wrapper and design.css — the same design system the four phases
// use — while keeping the household slug in the URL for attribution.

export const revalidate = 0;

async function getRegistryData(slug: string) {
  const [settings, householdRes, fundsRes, itemsRes] = await Promise.all([
    getSettings(),
    supabaseServer.from('households').select('*').eq('slug', slug).maybeSingle(),
    supabaseServer
      .from('registry_funds')
      .select('id, name, description, category, image_url')
      .eq('is_active', true)
      .order('sort_order', { ascending: true }),
    supabaseServer
      .from('registry_items')
      .select('id, name, description, price, category, image_url, quantity_available, quantity_claimed')
      .eq('is_active', true)
      .order('sort_order', { ascending: true }),
  ]);

  if (!householdRes.data) return null;

  if (fundsRes.error || itemsRes.error) {
    console.error('[registry:page] catalogue fetch failed', fundsRes.error ?? itemsRes.error);
  }

  return {
    settings,
    household: householdRes.data as Household,
    funds: (fundsRes.data ?? []) as CatalogFund[],
    items: (itemsRes.data ?? []) as CatalogItem[],
  };
}

export default async function RegistryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const data = await getRegistryData(slug);

  if (!data) notFound();

  // registry_enabled is the couple's on/off switch, so the page can be built out
  // and reviewed before guests can reach it. Admins keep access either way, using
  // the same cookie the /admin routes and the phase preview already gate on.
  if (!data.settings.registry_enabled && !(await isAdminAuthenticated())) {
    notFound();
  }

  const [savedCart, pendingTransfers] = await Promise.all([
    getSavedCart(data.household, data.funds, data.items),
    getPendingTransfers(data.household.id),
  ]);

  const { settings } = data;

  return (
    <RegistryClient
      slug={slug}
      householdName={data.household.name}
      // Same opaque ref shape the search endpoint returns, so the panel can
      // treat "me" and "someone else on the list" as one kind of tag.
      householdRef={householdRef(data.household.id)}
      settings={{
        coupleNames: data.settings.couple_names,
        heroEyebrow: data.settings.registry_hero_eyebrow,
        heroHeading: data.settings.registry_hero_heading,
        heroBody: data.settings.registry_hero_body,
        closingMessage: data.settings.registry_closing_message,
        // The registry gets its own hero photo so it can be scenic/holiday-themed
        // independent of the couple photo used on the other guest phases — falls
        // back to that shared photo only if a registry-specific one isn't set.
        heroPhotoUrl: data.settings.registry_hero_photo_url || data.settings.couple_photo_url || '',
        // PayID and BSB/account are independent — either configured is enough
        // to offer the bank-transfer path; the panel shows whichever exist.
        bankTransferConfigured: Boolean(data.settings.registry_payid || data.settings.registry_bank_bsb),
        storyHeading: data.settings.registry_story_heading,
        storyBody: data.settings.registry_story_body,
        travelPhotos: data.settings.registry_travel_photos,
      }}
      funds={data.funds}
      items={data.items}
      isPreview={!data.settings.registry_enabled}
      savedCart={savedCart}
      pendingTransfer={
        pendingTransfers.length > 0
          ? {
              amounts: pendingTransfers.map(t => Number(t.total_amount)),
              details: {
                payid: settings.registry_payid,
                payidName: settings.registry_payid_name,
                instructions: settings.registry_payid_instructions,
                bankBsb: settings.registry_bank_bsb,
                bankAccountNumber: settings.registry_bank_account_number,
                bankAccountName: settings.registry_bank_account_name,
                // Every order from a household carries the same reference.
                referenceCode: pendingTransfers[0].reference_code || data.household.slug.toUpperCase(),
                total: pendingTransfers.reduce((sum, t) => sum + Number(t.total_amount), 0),
              },
            }
          : null
      }
    />
  );
}

/**
 * Their cart from an unfinished card checkout (lib/registry/unfinished.ts),
 * checked against the catalogue as it is now: anything since claimed, sold out
 * or switched off is left out, and items take today's price. Funds keep the
 * amount the guest chose.
 */
async function getSavedCart(
  household: Household,
  funds: CatalogFund[],
  items: CatalogItem[]
): Promise<SavedCart | null> {
  const cart = await findUnfinishedCart(household.id);
  if (!cart) return null;

  const fundMap = new Map(funds.map(f => [f.id, f]));
  const itemMap = new Map(items.map(i => [i.id, i]));
  const selections: Selection[] = [];
  for (const line of cart.lines) {
    if (line.type === 'fund') {
      const fund = fundMap.get(line.id);
      if (fund) selections.push({ type: 'fund', id: fund.id, name: fund.name, amount: line.amount });
      continue;
    }
    const item = itemMap.get(line.id);
    const soldOut = item && item.quantity_available !== null && item.quantity_claimed >= item.quantity_available;
    if (item && !soldOut && !selections.some(s => s.type === 'item' && s.id === item.id)) {
      selections.push({ type: 'item', id: item.id, name: item.name, amount: Number(item.price) });
    }
  }
  if (selections.length === 0) return null;

  // Who it was from, as the panel shows it: guest-list households by name (the
  // same opaque ref the search hands out), everyone else as typed.
  const otherIds = cart.beneficiaries
    .map(b => b.householdId)
    .filter((id): id is string => Boolean(id) && id !== household.id);
  const { data: others } = otherIds.length
    ? await supabaseServer.from('households').select('id, name').in('id', otherIds)
    : { data: [] as { id: string; name: string }[] };
  const nameById = new Map((others ?? []).map(h => [h.id, h.name]));
  nameById.set(household.id, household.name);

  return {
    selections,
    message: cart.message ?? '',
    tags: cart.beneficiaries.flatMap(b =>
      b.householdId && nameById.has(b.householdId)
        ? [{ ref: householdRef(b.householdId), name: nameById.get(b.householdId)! }]
        : []
    ),
    freetextNames: cart.beneficiaries.flatMap(b => (b.freetextName ? [b.freetextName] : [])),
  };
}

/** Bank transfers they've told us about that haven't been marked received yet. */
async function getPendingTransfers(householdId: string) {
  const { data, error } = await supabaseServer
    .from('registry_orders')
    .select('total_amount, reference_code')
    .eq('submitting_household_id', householdId)
    .eq('status', 'manual_pending')
    .order('created_at', { ascending: true });
  if (error) {
    console.error('[registry:page] pending transfer lookup failed', error);
    return [];
  }
  return data ?? [];
}
