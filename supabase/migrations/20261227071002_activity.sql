-- What players tell each other: check-ins, follows and corrections.

create table public.check_ins (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  venue_id   uuid not null references public.venues (id) on delete cascade,
  sport      text not null references public.sports (id),
  is_here    boolean not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  unique (user_id, venue_id, sport)
);
comment on table public.check_ins is 'Only that the person was close enough. The phone''s location is never stored.';
create index check_ins_live on public.check_ins (venue_id, sport, expires_at);

create table public.follows (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  venue_id   uuid references public.venues (id) on delete cascade,
  run_id     uuid references public.runs (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, venue_id), unique (user_id, run_id),
  constraint one_thing check (num_nonnulls(venue_id, run_id) = 1)
);
create index follows_venue on public.follows (venue_id);
create index follows_run on public.follows (run_id);

create table public.corrections (
  id          bigint generated always as identity primary key,
  user_id     uuid references public.profiles (id) on delete set null,
  venue_id    uuid not null references public.venues (id) on delete cascade,
  session_id  uuid references public.sessions (id) on delete cascade,
  on_date     date,
  kind        text not null check (kind in ('closed', 'wrong_time', 'wrong_price', 'wrong_place', 'court_problem', 'my_gym', 'other')),
  note        text check (char_length(note) <= 300),
  status      text not null default 'open' check (status in ('open', 'fixed', 'dismissed')),
  reviewed_at timestamptz,
  created_at  timestamptz not null default now(),
  unique nulls not distinct (user_id, venue_id, session_id, on_date, kind)
);
create index corrections_open on public.corrections (created_at) where status = 'open';
create index corrections_session on public.corrections (session_id, on_date) where kind = 'closed';

/* Live means at least two people have checked in and neither has expired. */
create function private.people_here(p_venue_id uuid, p_sport text) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.check_ins
  where venue_id = p_venue_id and (p_sport is null or sport = p_sport) and is_here and expires_at > now()
$$;

/* Two different people said a session is closed on this date. */
create function private.reported_closed(p_session_id uuid, p_on_date date) returns boolean
language sql stable security definer set search_path = '' as $$
  select count(*) >= 2 from public.corrections
  where session_id = p_session_id and on_date = p_on_date and kind = 'closed' and status <> 'dismissed'
$$;

/* Meters are checked here and then forgotten. */
create function public.check_in(p_venue_id uuid, p_sport text, p_latitude double precision, p_longitude double precision, p_is_here boolean default true)
returns int language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_player(); spot extensions.geography;
begin
  select location into spot from public.venues where id = p_venue_id and status = 'active';
  if not found then raise exception 'venue_not_available'; end if;
  if p_latitude not between -90 and 90 or p_longitude not between -180 and 180 or not extensions.st_dwithin(spot,
    extensions.st_setsrid(extensions.st_makepoint(p_longitude, p_latitude), 4326)::extensions.geography, 150) then raise exception 'too_far'; end if;
  insert into public.check_ins (user_id, venue_id, sport, is_here, expires_at) values (me, p_venue_id, p_sport, p_is_here, now() + interval '90 minutes')
  on conflict (user_id, venue_id, sport) do update set is_here = excluded.is_here, created_at = now(), expires_at = excluded.expires_at;
  return private.people_here(p_venue_id, p_sport);
end $$;

create function public.check_out(p_venue_id uuid, p_sport text) returns void
language sql security definer set search_path = '' as $$
  update public.check_ins set expires_at = now() where user_id = auth.uid() and venue_id = p_venue_id and sport = p_sport and expires_at > now()
$$;

create function public.follow(p_venue_id uuid default null, p_run_id uuid default null, p_on boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if p_on then
    insert into public.follows (user_id, venue_id, run_id) values (auth.uid(), p_venue_id, p_run_id) on conflict do nothing;
  else
    delete from public.follows where user_id = auth.uid() and (venue_id = p_venue_id or run_id = p_run_id);
  end if;
end $$;

create function public.send_correction(p_venue_id uuid, p_kind text, p_note text default null, p_session_id uuid default null, p_on_date date default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if p_session_id is not null and not exists (select 1 from public.sessions where id = p_session_id and gym_id = p_venue_id) then raise exception 'session_not_found'; end if;
  if (select count(*) from public.corrections where user_id = auth.uid() and created_at > now() - interval '1 day') >= 10 then raise exception 'too_many_reports'; end if;
  insert into public.corrections (user_id, venue_id, session_id, on_date, kind, note)
  values (auth.uid(), p_venue_id, p_session_id, p_on_date, p_kind, nullif(trim(p_note), ''))
  on conflict (user_id, venue_id, session_id, on_date, kind) do update set note = coalesce(excluded.note, public.corrections.note), status = 'open';
end $$;

-- ── Telling followers ───────────────────────────────────────────────────────

/* A new game at a followed venue. For a weekly run, only its first date. */
create function private.tell_venue_followers() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.run_id is null or not exists (select 1 from public.games where run_id = new.run_id and id <> new.id and created_at <= new.created_at and starts_at < new.starts_at) then
    perform private.notify(f.user_id, 'follow', 'New game', private.game_name(new.id), new.id, false)
    from public.follows f
    where f.venue_id = new.venue_id and f.user_id is distinct from new.host_id and not private.blocked_pair(f.user_id, new.host_id);
  end if;
  return null;
end $$;
create trigger tell_venue_followers after insert on public.games for each row execute function private.tell_venue_followers();

/* A day ahead, regulars of a run hear how many spots are left. */
create function private.tell_run_followers() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.notify(f.user_id, 'follow', private.game_name(g.id),
    g.players_in || ' in, ' || (g.player_limit - g.players_in) || case when g.player_limit - g.players_in = 1 then ' spot left.' else ' spots left.' end, g.id, false)
  from public.games g join public.follows f on f.run_id = g.run_id
  where g.status <> 'cancelled' and g.players_in < g.player_limit and g.starts_at > now() and g.starts_at <= now() + interval '30 hours'
    and not exists (select 1 from public.game_players p where p.game_id = g.id and p.user_id = f.user_id)
    and not exists (select 1 from public.alerts a where a.game_id = g.id and a.user_id = f.user_id and a.kind = 'follow')
    and not private.blocked_pair(f.user_id, g.host_id);
end $$;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    perform cron.schedule('tell regulars', '10 * * * *', 'select private.tell_run_followers()');
  end if;
end $$;

alter table public.check_ins   enable row level security;
alter table public.follows     enable row level security;
alter table public.corrections enable row level security;

grant execute on function
  public.check_in(uuid, text, double precision, double precision, boolean), public.check_out(uuid, text),
  public.follow(uuid, uuid, boolean), public.send_correction(uuid, text, text, uuid, date)
  to authenticated;
