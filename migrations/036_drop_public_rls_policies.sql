-- 036: Make the original wedding tables server-only.
--
-- The site no longer uses the public (anon) Supabase key anywhere: every read and
-- write goes through the service-role client on the server (commit 481b887), and
-- the key is no longer shipped to browsers. But the key was public until then, and
-- these policies still let it read every guest, household, tag, answer, question
-- and phase, and UPDATE any guest row ("Allow anonymous RSVP updates").
--
-- The "authenticated" policies are dropped too: the site has no Supabase Auth
-- users, and if sign-up is enabled anyone could create an account and use them to
-- insert households/guests or read comms and templates.
--
-- Row level security stays ON for every table, with no policies left, which means
-- only the service role can read or write (as for all the newer tables). The
-- service role bypasses RLS, so the site is unaffected.
--
-- Destructive (drops policies), so it's run by hand in the Supabase SQL editor.

begin;

-- guests
drop policy if exists "Enable read access for all users" on public.guests;
drop policy if exists "Allow anonymous RSVP updates" on public.guests;
drop policy if exists "Enable insert for authenticated users" on public.guests;
drop policy if exists "Enable update for authenticated users" on public.guests;

-- households
drop policy if exists "Enable read access for all users" on public.households;
drop policy if exists "Enable insert for authenticated users" on public.households;
drop policy if exists "Enable update for authenticated users" on public.households;

-- guest_tags
drop policy if exists "Enable read access for all users" on public.guest_tags;
drop policy if exists "Enable insert for authenticated users" on public.guest_tags;

-- custom_answers
drop policy if exists "Enable read access for all users" on public.custom_answers;
drop policy if exists "Enable insert for authenticated users" on public.custom_answers;
drop policy if exists "Enable update for authenticated users" on public.custom_answers;

-- custom_questions
drop policy if exists "Enable read access for all users" on public.custom_questions;
drop policy if exists "Enable insert for authenticated users" on public.custom_questions;
drop policy if exists "Enable update for authenticated users" on public.custom_questions;

-- phases
drop policy if exists "Enable read access for all users" on public.phases;
drop policy if exists "Enable insert for authenticated users" on public.phases;

-- communications
drop policy if exists "Enable read access for authenticated users" on public.communications;
drop policy if exists "Enable insert for authenticated users" on public.communications;

-- email_templates
drop policy if exists "Enable read access for authenticated users" on public.email_templates;
drop policy if exists "Enable insert for authenticated users" on public.email_templates;
drop policy if exists "Enable update for authenticated users" on public.email_templates;

-- Belt and braces: RLS stays on everywhere.
alter table public.guests enable row level security;
alter table public.households enable row level security;
alter table public.guest_tags enable row level security;
alter table public.custom_answers enable row level security;
alter table public.custom_questions enable row level security;
alter table public.phases enable row level security;
alter table public.communications enable row level security;
alter table public.email_templates enable row level security;

commit;

-- ── Undo (only if something unexpectedly breaks) ──
-- Recreating just the read policies restores the old public reads:
--   create policy "Enable read access for all users" on public.guests for select using (true);
--   create policy "Enable read access for all users" on public.households for select using (true);
--   create policy "Enable read access for all users" on public.guest_tags for select using (true);
--   create policy "Enable read access for all users" on public.custom_answers for select using (true);
--   create policy "Enable read access for all users" on public.custom_questions for select using (true);
--   create policy "Enable read access for all users" on public.phases for select using (true);
-- and the old anonymous guest update:
--   create policy "Allow anonymous RSVP updates" on public.guests for update using (true) with check (true);
