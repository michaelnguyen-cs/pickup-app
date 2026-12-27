-- Alerts. Each one is saved for the app, and may also be pushed to a phone.

alter table public.profiles
  add column alert_games   boolean not null default true,
  add column alert_follows boolean not null default true;

create table public.push_tokens (
  token      text primary key check (token ~ '^Expo(nent)?PushToken\[.+\]$'),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index push_tokens_user on public.push_tokens (user_id);

create table public.alerts (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  game_id    uuid references public.games (id) on delete cascade,
  kind       text not null,
  title      text not null,
  body       text not null,
  push_after timestamptz,
  pushed_at  timestamptz,
  read_at    timestamptz,
  created_at timestamptz not null default clock_timestamp()
);
comment on column public.alerts.push_after is 'Null means it shows in the app only.';
create index alerts_user on public.alerts (user_id, created_at desc);
create index alerts_to_push on public.alerts (push_after) where pushed_at is null and push_after is not null;

/* For example: Basketball at Penguin Park, Tue 7:00 PM */
create function private.game_name(p_game_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select s.name || ' at ' || v.name || ', ' || to_char(g.starts_at at time zone g.time_zone, 'Dy FMHH12:MI AM')
  from public.games g join public.venues v on v.id = g.venue_id join public.sports s on s.id = g.sport
  where g.id = p_game_id
$$;

/* Game-day changes always push. Everything else keeps to two a day and waits out the night. */
create function private.notify(p_user_id uuid, p_kind text, p_title text, p_body text, p_game_id uuid, p_game_day boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  person public.profiles;
  local  timestamp := now() at time zone 'America/New_York';
  push   timestamptz := now();
begin
  select * into person from public.profiles where id = p_user_id;
  if not found then return; end if;
  if p_game_day then
    if not person.alert_games then push := null; end if;
  else
    if not person.alert_follows or (select count(*) from public.alerts a
      where a.user_id = p_user_id and a.kind = 'follow' and a.push_after is not null and a.created_at > now() - interval '24 hours') >= 2 then push := null;
    elsif local::time >= time '22:00' then push := (local::date + 1 + time '08:00') at time zone 'America/New_York';
    elsif local::time < time '08:00' then push := (local::date + time '08:00') at time zone 'America/New_York';
    end if;
  end if;
  insert into public.alerts (user_id, game_id, kind, title, body, push_after) values (p_user_id, p_game_id, p_kind, p_title, p_body, push);
end $$;

-- ── Actions ─────────────────────────────────────────────────────────────────

create function public.my_alerts() returns table (id bigint, game_id uuid, kind text, title text, body text, is_new boolean, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.id, a.game_id, a.kind, a.title, a.body, a.read_at is null, a.created_at from public.alerts a
  where a.user_id = auth.uid() and a.created_at > now() - interval '14 days' order by a.created_at desc, a.id desc limit 50
$$;

create function public.mark_alerts_read() returns void
language sql security definer set search_path = '' as $$
  update public.alerts set read_at = now() where user_id = auth.uid() and read_at is null
$$;

/* One phone belongs to whoever signed in on it last. */
create function public.save_push_token(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  insert into public.push_tokens (token, user_id) values (p_token, auth.uid()) on conflict (token) do update set user_id = excluded.user_id;
end $$;

create function public.remove_push_token(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_tokens where token = p_token and user_id = auth.uid()
$$;

-- ── For the sender (supabase/functions/send-alerts) ─────────────────────────

/* Hands over alerts that are due and marks them sent, so none goes out twice. */
create function public.take_alerts(p_limit int default 100) returns table (token text, title text, body text, game_id uuid)
language sql security definer set search_path = '' as $$
  with due as (
    select a.id from public.alerts a where a.pushed_at is null and a.push_after <= now() and a.created_at > now() - interval '1 day'
    order by a.push_after limit p_limit for update skip locked
  ), taken as (
    update public.alerts a set pushed_at = now() from due where a.id = due.id returning a.user_id, a.title, a.body, a.game_id
  )
  select t.token, taken.title, taken.body, taken.game_id from taken join public.push_tokens t on t.user_id = taken.user_id
$$;

create function public.drop_push_tokens(p_tokens text[]) returns void
language sql security definer set search_path = '' as $$ delete from public.push_tokens where token = any (p_tokens) $$;

alter table public.push_tokens enable row level security;
alter table public.alerts      enable row level security;

grant execute on function public.my_alerts(), public.mark_alerts_read(), public.save_push_token(text), public.remove_push_token(text) to authenticated;

-- ── Timers ──────────────────────────────────────────────────────────────────
-- The in-memory test database has no pg_cron, so tests call the checks directly.

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('game checks', '*/5 * * * *', 'select private.run_game_checks()');
    perform cron.schedule('extend weekly runs', '20 8 * * *', 'select private.extend_runs()');
  end if;
end $$;
