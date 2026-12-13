-- 037: RSVP endpoint hardening (security step 3).
--
-- guests.is_plus_one: marks guests a household added themselves through the
-- RSVP form. The RSVP endpoint may only ever remove these; invited guests are
-- never deleted by an RSVP. All existing guests are invited guests (as of
-- 2026-12-13 no RSVP-created plus-ones exist: the two households that have
-- replied have a plus-one allowance of 0), so the default of false is correct.
--
-- rsvp_submissions: one row per accepted RSVP submission. Used to cap the
-- confirmation emails/SMS an RSVP can trigger (10 per household per 24 hours),
-- and as a simple record of when each household replied.
--
-- Additive only.

alter table public.guests
  add column if not exists is_plus_one boolean not null default false;

create table if not exists public.rsvp_submissions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  submitted_at timestamptz not null default now(),
  is_first_submission boolean not null,
  messages_sent boolean not null default false
);

create index if not exists rsvp_submissions_household_time_idx
  on public.rsvp_submissions (household_id, submitted_at desc);

-- Server-only, like every other table: RLS on, no policies.
alter table public.rsvp_submissions enable row level security;
