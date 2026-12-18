import { NextRequest, NextResponse } from 'next/server';
import { LIMITS, withinRateLimit } from '@/lib/rateLimit';
import { getSettings } from '@/lib/supabase';
import {
  createOrder,
  getHouseholdBySlug,
  validateSelections,
  type IncomingBeneficiary,
  type IncomingSelection,
} from '@/lib/registry/orders';
import { supersedeUnfinishedCarts } from '@/lib/registry/unfinished';

// The no-fees path: the guest transfers the money themselves via PayID and
// quotes a reference code, and an admin ticks "Mark as received" once it lands.
//
// Same body shape and same validation as the Stripe route — a guest switching
// between the two payment buttons must get identical availability behaviour,
// including the 409.

type ManualBody = {
  slug?: string;
  selections?: IncomingSelection[];
  beneficiaries?: IncomingBeneficiary[];
  message?: string;
  // true = show the guest the bank details without recording anything, so they
  // can still back out and pay by card. The order is only created on the
  // follow-up call without this flag, once they confirm.
  preview?: boolean;
};

export async function POST(request: NextRequest) {
  if (!(await withinRateLimit(request, LIMITS.registryOrder))) {
    return NextResponse.json({ message: 'Too many attempts. Please wait a few minutes and try again.' }, { status: 429 });
  }
  let body: ManualBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: 'Invalid request body' }, { status: 400 });
  }

  const { slug, selections, beneficiaries, message, preview } = body;

  if (!slug) {
    return NextResponse.json({ message: 'Missing slug' }, { status: 400 });
  }

  const household = await getHouseholdBySlug(slug);
  if (!household) {
    return NextResponse.json({ message: 'We could not find your invitation.' }, { status: 404 });
  }

  const settings = await getSettings();
  // Without a PayID or BSB/account there is nothing to show the guest, and an
  // order created here would be un-payable. Better to fail now and fall back
  // to the card path. PayID and BSB/account are independent — either is enough.
  if (!settings.registry_payid && !settings.registry_bank_bsb) {
    console.error('[registry:contribute-manual] no PayID or bank details configured');
    return NextResponse.json(
      { message: 'Bank transfer is not set up yet — please use the card option.' },
      { status: 503 }
    );
  }

  const validation = await validateSelections(selections ?? []);
  if (!validation.ok) {
    if (validation.invalid.length === 0) {
      return NextResponse.json({ message: 'Please choose at least one gift.' }, { status: 400 });
    }
    return NextResponse.json(
      {
        message: 'Some of your selections are no longer available.',
        invalid: validation.invalid,
      },
      { status: 409 }
    );
  }

  // The household's own slug, so the reference reads as their name rather than
  // an opaque code — easier to type into a banking app and to recognise in the
  // bank feed. Every gift from this household carries the same reference,
  // since it identifies the giver rather than one specific order.
  const referenceCode = household.slug.toUpperCase();

  const details = {
    payid: settings.registry_payid,
    payidName: settings.registry_payid_name,
    instructions: settings.registry_payid_instructions,
    bankBsb: settings.registry_bank_bsb,
    bankAccountNumber: settings.registry_bank_account_number,
    bankAccountName: settings.registry_bank_account_name,
    referenceCode,
    total: validation.total,
  };

  if (preview === true) {
    return NextResponse.json(details);
  }

  // A cart refilled from an unfinished card checkout is now being paid this
  // way instead, so that card order is done with.
  await supersedeUnfinishedCarts(household.id);

  const created = await createOrder({
    submittingHouseholdId: household.id,
    paymentMethod: 'payid_manual',
    status: 'manual_pending',
    selections: validation.selections,
    total: validation.total,
    beneficiaries,
    message,
    referenceCode,
  });

  if ('error' in created) {
    return NextResponse.json({ message: 'Failed to create your gift order.' }, { status: 500 });
  }

  return NextResponse.json(details);
}
