import { supabaseServer } from '@/lib/supabase';
import { getStripe } from '@/lib/stripe/client';

// Unfinished card checkouts (migration 040).
//
// A guest who goes to Stripe but doesn't pay leaves an order behind. Rather than
// making them start again (and leaving a second order in the log when they do),
// the registry page refills their cart from that order, and every new checkout
// first closes off the old one. So a household has at most one unfinished card
// order that is still live (superseded_at NULL), and it's always their latest.
//
// The one thing this must never do is treat a paid checkout as unfinished. The
// webhook can land a few seconds after Stripe sends the guest back, so a
// 'pending' order is checked with Stripe before it's restored or closed off.

export type UnfinishedCart = {
  orderId: string;
  lines: { type: 'fund' | 'item'; id: string; amount: number }[];
  message: string | null;
  beneficiaries: { householdId: string | null; freetextName: string | null }[];
};

type SessionState = 'open' | 'complete' | 'expired' | 'unknown';

async function sessionState(sessionId: string): Promise<SessionState> {
  try {
    const session = await getStripe().checkout.sessions.retrieve(sessionId);
    return session.status ?? 'unknown';
  } catch (err) {
    console.error('[registry:unfinished] could not read checkout session', sessionId, err);
    return 'unknown';
  }
}

/**
 * The household's unfinished card order, if their most recent gift attempt was
 * one and they haven't moved on from it. Null whenever in doubt: an empty cart
 * is a small annoyance, a refilled cart for gifts they've just paid for is not.
 */
export async function findUnfinishedCart(householdId: string): Promise<UnfinishedCart | null> {
  const { data: latest, error } = await supabaseServer
    .from('registry_orders')
    .select('id, payment_method, status, stripe_checkout_session_id, message')
    .eq('submitting_household_id', householdId)
    .is('superseded_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error('[registry:unfinished] order lookup failed', householdId, error);
    return null;
  }
  // Their latest gift was paid, or was a bank transfer: nothing to pick up.
  if (!latest || latest.payment_method !== 'stripe') return null;
  if (latest.status !== 'pending' && latest.status !== 'abandoned') return null;

  if (latest.status === 'pending') {
    if (!latest.stripe_checkout_session_id) return null;
    const state = await sessionState(latest.stripe_checkout_session_id);
    // 'complete' = paid (or a PayTo payment on its way); the webhook just hasn't
    // caught up. 'unknown' = Stripe unreachable, so don't guess.
    if (state === 'complete' || state === 'unknown') return null;
  }

  const [linesRes, beneficiariesRes] = await Promise.all([
    supabaseServer.from('registry_order_items').select('fund_id, item_id, amount').eq('order_id', latest.id),
    supabaseServer
      .from('registry_order_beneficiaries')
      .select('household_id, guest_name_freetext')
      .eq('order_id', latest.id),
  ]);

  if (linesRes.error || beneficiariesRes.error) {
    console.error('[registry:unfinished] order detail lookup failed', latest.id, linesRes.error ?? beneficiariesRes.error);
    return null;
  }

  const lines = (linesRes.data ?? []).flatMap((line): UnfinishedCart['lines'] => {
    if (line.fund_id) return [{ type: 'fund', id: line.fund_id, amount: Number(line.amount) }];
    if (line.item_id) return [{ type: 'item', id: line.item_id, amount: Number(line.amount) }];
    return []; // The fund or item has since been deleted.
  });

  return {
    orderId: latest.id,
    lines,
    message: latest.message,
    beneficiaries: (beneficiariesRes.data ?? []).map(b => ({
      householdId: b.household_id,
      freetextName: b.guest_name_freetext,
    })),
  };
}

/**
 * Closes off the household's unfinished card orders: they've checked out again,
 * chosen bank transfer, or emptied their cart. A Stripe page still open for one
 * of them is expired first, so the old page can't take a second payment.
 *
 * Never throws. Failing here mustn't stop the guest giving their gift; the worst
 * case is an extra "Not completed" row in the admin log.
 */
export async function supersedeUnfinishedCarts(householdId: string): Promise<void> {
  const { data: orders, error } = await supabaseServer
    .from('registry_orders')
    .select('id, status, stripe_checkout_session_id')
    .eq('submitting_household_id', householdId)
    .eq('payment_method', 'stripe')
    .in('status', ['pending', 'abandoned'])
    .is('superseded_at', null);

  if (error) {
    console.error('[registry:unfinished] supersede lookup failed', householdId, error);
    return;
  }

  for (const order of orders ?? []) {
    if (order.status === 'pending' && order.stripe_checkout_session_id) {
      const sessionId = order.stripe_checkout_session_id;
      let state = await sessionState(sessionId);
      if (state === 'open') {
        try {
          await getStripe().checkout.sessions.expire(sessionId);
          state = 'expired';
        } catch (err) {
          // Most likely they paid on the old page in the meantime. Re-read.
          console.error('[registry:unfinished] could not expire checkout session', sessionId, err);
          state = await sessionState(sessionId);
        }
      }
      // Paid, or we can't tell: leave it for the webhook to settle.
      if (state !== 'expired') continue;
    }

    const { error: updateError } = await supabaseServer
      .from('registry_orders')
      .update({ status: 'abandoned', superseded_at: new Date().toISOString() })
      .eq('id', order.id)
      .in('status', ['pending', 'abandoned']);

    if (updateError) {
      console.error('[registry:unfinished] supersede update failed', order.id, updateError);
    }
  }
}
