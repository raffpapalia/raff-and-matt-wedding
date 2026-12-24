-- One function to count an invite open, used by /api/invite-open.
--
-- Opens used to be counted when the server rendered /invite/[slug], so link
-- checkers (carrier scam filters, message previews, email scanners) counted as
-- opens. The page now reports an open itself once it has been on screen in a
-- real browser, and this function records it.
--
-- It also fixes the lifetime counter: the page did read-then-write
-- (link_open_count = old value + 1), so two loads at once could lose one.
-- Here both the lifetime columns and the per-phase row are updated atomically.

create or replace function public.record_invite_open(p_household_id uuid, p_phase text)
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.households
     set link_open_count = coalesce(link_open_count, 0) + 1,
         link_first_opened_at = coalesce(link_first_opened_at, now()),
         link_last_opened_at = now()
   where id = p_household_id;

  insert into public.household_phase_opens (household_id, phase, open_count, first_opened_at, last_opened_at)
  values (p_household_id, p_phase, 1, now(), now())
  on conflict (household_id, phase) do update
    set open_count = public.household_phase_opens.open_count + 1,
        last_opened_at = now();
$$;

revoke execute on function public.record_invite_open(uuid, text) from public, anon, authenticated;
grant execute on function public.record_invite_open(uuid, text) to service_role;
