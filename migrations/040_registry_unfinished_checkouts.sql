-- Unfinished card checkouts.
--
-- A guest who reaches Stripe but doesn't pay leaves a 'pending' order behind.
-- Until now nothing ever moved it on: the Stripe page expires after 24 hours,
-- but the webhook didn't listen for that, so the order sat at "Awaiting
-- payment" forever, and the guest's cart (held only in the page) was gone, so
-- coming back meant starting again and a second order in the log.
--
-- Now:
--   * status 'abandoned' — the card checkout was never paid: Stripe's page
--     expired (checkout.session.expired) or the guest moved on. Shown in admin
--     as "Not completed".
--   * superseded_at — set when the guest has moved on from that cart (checked
--     out again, chose bank transfer, or emptied it). Until it's set, the
--     registry page refills the guest's cart from the order, so they can pick
--     up where they left off. Only one unfinished card order per household is
--     ever live; starting a new checkout supersedes the old one first.

ALTER TABLE public.registry_orders
  ADD COLUMN IF NOT EXISTS superseded_at TIMESTAMPTZ;

COMMENT ON COLUMN public.registry_orders.superseded_at IS
  'Unfinished card order the guest has moved on from; NULL means the registry page may restore it as their cart.';

-- Orders whose Stripe page has already expired (24 hours) were never told so.
-- They stay restorable (superseded_at stays NULL); only the label changes.
UPDATE public.registry_orders
SET status = 'abandoned'
WHERE payment_method = 'stripe'
  AND status = 'pending'
  AND created_at < now() - interval '24 hours';
