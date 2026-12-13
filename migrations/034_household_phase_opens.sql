-- Invite link opens, per household per phase.
--
-- households.link_open_count / link_first_opened_at / link_last_opened_at are
-- lifetime totals, so once the site moved from Save the Date to the Invitation
-- they could no longer say who had opened *this* phase's invitation. This keeps
-- one row per (household, phase): how many times the link was opened while that
-- phase was live, and when first/last. The lifetime columns stay as they are.
--
-- Written only by app/invite/[slug]/page.tsx (service role) via
-- record_household_phase_open(); admin previews are skipped there.

create table if not exists public.household_phase_opens (
  household_id uuid not null references public.households(id) on delete cascade,
  phase text not null check (phase in ('save_the_date', 'invitation', 'pre_wedding', 'thank_you')),
  open_count integer not null default 0,
  first_opened_at timestamptz,
  last_opened_at timestamptz,
  -- true for rows backfilled from the lifetime columns, where the count (and for
  -- the Invitation, the first-open time) couldn't be recovered exactly.
  count_is_estimate boolean not null default false,
  primary key (household_id, phase)
);

-- Admin-only data: RLS on with no policies, so only the service role can read or write.
alter table public.household_phase_opens enable row level security;

-- Atomic "count one open" so concurrent page loads can't lose an increment.
create or replace function public.record_household_phase_open(p_household_id uuid, p_phase text)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.household_phase_opens (household_id, phase, open_count, first_opened_at, last_opened_at)
  values (p_household_id, p_phase, 1, now(), now())
  on conflict (household_id, phase) do update
    set open_count = public.household_phase_opens.open_count + 1,
        last_opened_at = now();
$$;

revoke execute on function public.record_household_phase_open(uuid, text) from public, anon, authenticated;
grant execute on function public.record_household_phase_open(uuid, text) to service_role;

-- ── Backfill ──
-- The site switched from Save the Date to the Invitation at 2026-12-13 00:18:45 UTC
-- (phases table). Opens before that were the Save the Date; any open after it showed
-- the Invitation.

-- Save the Date: first open is exact. The count is exact unless the household has
-- also opened since the switch (then some of the lifetime count belongs to the
-- Invitation, and the Save the Date's own last-open time is unknown).
insert into public.household_phase_opens (household_id, phase, open_count, first_opened_at, last_opened_at, count_is_estimate)
select
  id,
  'save_the_date',
  greatest(link_open_count, 1),
  link_first_opened_at,
  case when link_last_opened_at < '2026-12-13 00:18:45+00' then link_last_opened_at end,
  link_last_opened_at >= '2026-12-13 00:18:45+00'
from public.households
where link_first_opened_at is not null
  and link_first_opened_at < '2026-12-13 00:18:45+00'
on conflict (household_id, phase) do nothing;

-- Invitation: we only know they opened at least once since the switch, and when last.
insert into public.household_phase_opens (household_id, phase, open_count, first_opened_at, last_opened_at, count_is_estimate)
select id, 'invitation', 1, null, link_last_opened_at, true
from public.households
where link_last_opened_at >= '2026-12-13 00:18:45+00'
on conflict (household_id, phase) do nothing;
