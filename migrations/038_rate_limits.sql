-- 038: Fixed-window rate limiting for public endpoints (security step 4).
--
-- lib/rateLimit.ts calls rate_limit_hit(key, window_seconds, max) for the admin
-- login, RSVP, invitation-link lookup and registry endpoints. The key is
-- "<bucket>:<hash of the visitor's IP>": IPs themselves are never stored.
-- Returns true while the caller is within the limit for the current window.
--
-- Old windows are swept opportunistically (about 1 call in 100) so the table
-- stays small without a scheduled job.

create table if not exists public.rate_limit_hits (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key, window_start)
);

-- Server-only: RLS on, no policies.
alter table public.rate_limit_hits enable row level security;

create or replace function public.rate_limit_hit(p_key text, p_window_seconds integer, p_max integer)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits integer;
begin
  insert into public.rate_limit_hits (key, window_start, hits)
  values (p_key, v_window, 1)
  on conflict (key, window_start) do update
    set hits = public.rate_limit_hits.hits + 1
  returning hits into v_hits;

  if random() < 0.01 then
    delete from public.rate_limit_hits where window_start < now() - interval '2 days';
  end if;

  return v_hits <= p_max;
end;
$$;

revoke execute on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;
