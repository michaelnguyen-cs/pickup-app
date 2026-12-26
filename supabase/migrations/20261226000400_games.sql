-- Games posted by players, once or every week. The app cannot read or write
-- these tables directly. It goes through functions, which check the rules.

create table public.runs (
  id              uuid primary key default gen_random_uuid(),
  venue_id        uuid not null references public.venues (id),
  host_id         uuid references public.profiles (id) on delete set null,
  sport           text not null references public.sports (id),
  level           text not null,
  note            text,
  cost_cents      int,
  weekday         int  not null check (weekday between 0 and 6),
  starts_local    time not null,
  lasts           interval not null,
  time_zone       text not null,
  starts_on       date not null,
  player_limit    int not null,
  minimum_players int not null,
  stopped_at      timestamptz,
  created_at      timestamptz not null default now()
);
comment on table public.runs is 'A weekly run keeps local time and a time zone. Each date is its own row in games.';
create index runs_host on public.runs (host_id);
create index runs_venue on public.runs (venue_id);

create table public.games (
  id              uuid primary key default gen_random_uuid(),
  venue_id        uuid not null references public.venues (id),
  host_id         uuid references public.profiles (id) on delete set null,
  run_id          uuid references public.runs (id) on delete set null,
  on_date         date not null,
  sport           text not null references public.sports (id),
  level           text not null default 'any' check (level in ('any', 'beginner', 'intermediate', 'advanced')),
  note            text check (char_length(note) <= 200),
  cost_cents      int check (cost_cents between 0 and 10000),
  starts_at       timestamptz not null,
  ends_at         timestamptz not null check (ends_at > starts_at),
  time_zone       text not null,
  player_limit    int not null default 10 check (player_limit between 2 and 40),
  minimum_players int not null default 2 check (minimum_players >= 2),
  players_in      int not null default 0,
  players_waiting int not null default 0,
  status          text not null default 'planned' check (status in ('planned', 'confirmed', 'cancelled')),
  cancel_reason   text check (char_length(cancel_reason) <= 200),
  asked_at        timestamptz,
  checked_at      timestamptz,
  created_at      timestamptz not null default now(),
  unique (run_id, on_date),
  constraint minimum_fits_limit check (minimum_players <= player_limit)
);
comment on column public.games.cost_cents is 'Null means the host did not say. 0 means free.';
comment on column public.games.asked_at is 'When players were asked In or Out, three hours before.';
comment on column public.games.checked_at is 'When the headcount was checked, two hours before.';
create index games_upcoming on public.games (starts_at) where status <> 'cancelled';
create index games_venue on public.games (venue_id, starts_at);
create index games_host on public.games (host_id);

create table public.game_players (
  game_id      uuid not null references public.games (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  status       text not null check (status in ('in', 'waiting', 'out')),
  joined_at    timestamptz not null default clock_timestamp(),
  confirmed_at timestamptz,
  primary key (game_id, user_id)
);
create index game_players_user on public.game_players (user_id);

-- Preset messages only. There is no free chat to moderate.
create table public.game_updates (
  id         bigint generated always as identity primary key,
  game_id    uuid not null references public.games (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (kind in ('running_late', 'on_my_way', 'bringing_ball', 'court_busy', 'starting_now', 'need_players')),
  created_at timestamptz not null default clock_timestamp()
);
create index game_updates_game on public.game_updates (game_id);

-- ── Helpers ─────────────────────────────────────────────────────────────────

create table private.blocked_words (word text primary key check (word = lower(word)));
comment on table private.blocked_words is 'Words refused in names and notes. Add them from the Supabase dashboard.';

/* Refuses links, emails, phone numbers and blocked words in anything other people read. */
create function private.clean_text(p_text text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare tidy text := nullif(trim(regexp_replace(p_text, '\s+', ' ', 'g')), '');
begin
  if tidy ~* '(https?:|www\.|@[a-z]|\m[a-z0-9-]+\.(com|net|org|io|gg|me|co|ly|app|xyz)\M|(\d[ .()-]*){7,})' then raise exception 'no_contact_details'; end if;
  if exists (select 1 from private.blocked_words w where lower(tidy) ~ ('\m' || regexp_replace(w.word, '([^a-z0-9 ])', '\\\1', 'g') || '\M')) then
    raise exception 'blocked_words';
  end if;
  return tidy;
end $$;

create function private.time_zone_of(p_venue_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select time_zone from public.gyms where venue_id = p_venue_id), 'America/New_York')
$$;

create function private.count_players() returns trigger
language plpgsql security definer set search_path = '' as $$
declare target uuid := coalesce(new.game_id, old.game_id);
begin
  update public.games g set players_in = c.playing, players_waiting = c.waiting
  from (select count(*) filter (where status = 'in') as playing, count(*) filter (where status = 'waiting') as waiting
        from public.game_players where game_id = target) c
  where g.id = target;
  return null;
end $$;
create trigger count_players after insert or delete or update of status on public.game_players
  for each row execute function private.count_players();

/* Games posted less than three hours ahead skip the check, because the host just said yes. */
create function private.start_new_game() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.starts_at <= now() + interval '3 hours' then
    new.status := 'confirmed'; new.asked_at := now(); new.checked_at := now();
  end if;
  return new;
end $$;
create trigger start_new_game before insert on public.games for each row execute function private.start_new_game();

create function private.add_host() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.host_id is not null then
    insert into public.game_players (game_id, user_id, status, confirmed_at) values (new.id, new.host_id, 'in', new.asked_at);
  end if;
  return null;
end $$;
create trigger add_host after insert on public.games for each row execute function private.add_host();

/* Creates the missing dates of a weekly run for the next 28 days. */
create function private.add_run_dates(p_run_id uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.games (venue_id, host_id, run_id, on_date, sport, level, note, cost_cents, starts_at, ends_at, time_zone, player_limit, minimum_players)
  select r.venue_id, r.host_id, r.id, d.on_date, r.sport, r.level, r.note, r.cost_cents,
         (d.on_date + r.starts_local) at time zone r.time_zone, ((d.on_date + r.starts_local) at time zone r.time_zone) + r.lasts,
         r.time_zone, r.player_limit, r.minimum_players
  from public.runs r
  join public.venues v on v.id = r.venue_id and v.status = 'active' and v.hosting_allowed
  cross join lateral (select (now() at time zone r.time_zone)::date + n as on_date from generate_series(0, 28) n) d
  where r.id = p_run_id and r.stopped_at is null and r.host_id is not null
    and d.on_date >= r.starts_on and extract(dow from d.on_date) = r.weekday
    and (d.on_date + r.starts_local) at time zone r.time_zone > now()
  order by d.on_date
  on conflict (run_id, on_date) do nothing
$$;

/* Gives open spots to the waitlist, first come first served. */
create function private.fill_spots(p_game_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare game public.games; next_up uuid;
begin
  loop
    select * into game from public.games where id = p_game_id;
    exit when game.players_in >= game.player_limit;
    select user_id into next_up from public.game_players where game_id = p_game_id and status = 'waiting' order by joined_at limit 1;
    exit when not found;
    update public.game_players set status = 'in', confirmed_at = null where game_id = p_game_id and user_id = next_up;
    perform private.notify(next_up, 'spot_open', 'You''re in', 'A spot opened for ' || private.game_name(p_game_id) || '. Tap Out if you can''t make it.', p_game_id, true);
  end loop;
end $$;

create function private.drop_player(p_game_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.game_players set status = 'out', confirmed_at = null
   where game_id = p_game_id and user_id = p_user_id and status <> 'out';
  perform private.fill_spots(p_game_id);
end $$;

create function private.call_off(p_game_id uuid, p_reason text, p_by uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.games set status = 'cancelled', cancel_reason = p_reason where id = p_game_id;
  perform private.notify(p.user_id, 'called_off', 'Game called off', private.game_name(p_game_id) || ' is off.' || coalesce(' ' || p_reason, ''), p_game_id, true)
  from public.game_players p where p.game_id = p_game_id and p.status in ('in', 'waiting') and p.user_id is distinct from p_by;
end $$;

create function private.end_run(p_run_id uuid, p_reason text, p_by uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.runs set stopped_at = now() where id = p_run_id and stopped_at is null;
  perform private.call_off(g.id, p_reason, p_by)
  from public.games g where g.run_id = p_run_id and g.status <> 'cancelled' and g.starts_at > now();
end $$;

-- ── Actions ─────────────────────────────────────────────────────────────────

create function public.host_game(
  p_venue_id uuid, p_sport text, p_starts_at timestamptz, p_ends_at timestamptz,
  p_player_limit int default 10, p_minimum_players int default 2, p_level text default 'any', p_note text default null,
  p_cost_cents int default null, p_weekly boolean default false
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me    uuid := private.require_player();
  venue public.venues;
  zone  text := private.time_zone_of(p_venue_id);
  note  text := private.clean_text(p_note);
  local timestamp := p_starts_at at time zone zone;
  run   uuid;
  game  uuid;
begin
  select * into venue from public.venues where id = p_venue_id;
  if not found or venue.status <> 'active' then raise exception 'venue_not_available'; end if;
  if not venue.hosting_allowed then raise exception 'hosting_not_allowed'; end if;
  if p_starts_at < now() then raise exception 'start_in_past'; end if;
  if p_starts_at > now() + interval '28 days' then raise exception 'too_far_ahead'; end if;
  if p_ends_at - p_starts_at not between interval '30 minutes' and interval '6 hours' then raise exception 'bad_times'; end if;
  if (select count(*) from public.games where host_id = me and run_id is null and status <> 'cancelled' and starts_at > now()) >= 5
     or (p_weekly and (select count(*) from public.runs where host_id = me and stopped_at is null) >= 5) then raise exception 'too_many_games'; end if;

  if p_weekly then
    insert into public.runs (venue_id, host_id, sport, level, note, cost_cents, weekday, starts_local, lasts, time_zone, starts_on, player_limit, minimum_players)
    values (p_venue_id, me, p_sport, p_level, note, p_cost_cents, extract(dow from local), local::time, p_ends_at - p_starts_at, zone, local::date, p_player_limit, p_minimum_players)
    returning id into run;
    perform private.add_run_dates(run);
    select id into game from public.games where run_id = run order by starts_at limit 1;
  else
    insert into public.games (venue_id, host_id, on_date, sport, level, note, cost_cents, starts_at, ends_at, time_zone, player_limit, minimum_players)
    values (p_venue_id, me, local::date, p_sport, p_level, note, p_cost_cents, p_starts_at, p_ends_at, zone, p_player_limit, p_minimum_players)
    returning id into game;
  end if;
  return game;
end $$;

/* Returns 'in', or 'waiting' when the game is full. */
create function public.join_game(p_game_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me     uuid := private.require_player();
  game   public.games;
  result text;
begin
  -- Locking the game means two people cannot take the last spot together.
  select * into game from public.games where id = p_game_id for update;
  if not found or private.is_blocked(game.host_id) then raise exception 'game_not_found'; end if;
  if game.status = 'cancelled' or game.ends_at <= now() then raise exception 'game_not_open'; end if;
  select status into result from public.game_players where game_id = p_game_id and user_id = me and status <> 'out';
  if found then return result; end if;
  result := case when game.players_in < game.player_limit then 'in' else 'waiting' end;
  insert into public.game_players (game_id, user_id, status, confirmed_at)
  values (p_game_id, me, result, case when game.asked_at is not null then now() end)
  on conflict (game_id, user_id) do update set status = excluded.status, confirmed_at = excluded.confirmed_at, joined_at = excluded.joined_at;
  return result;
end $$;

create function public.leave_game(p_game_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare game public.games;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into game from public.games where id = p_game_id for update;
  if not found then raise exception 'game_not_found'; end if;
  if game.host_id = auth.uid() then raise exception 'host_cannot_leave'; end if;
  if game.status = 'cancelled' or game.ends_at <= now() then raise exception 'game_not_open'; end if;
  perform private.drop_player(p_game_id, auth.uid());
end $$;

/* The In answer on game day. When the host says In, the game is confirmed. */
create function public.confirm_game(p_game_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare game public.games;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into game from public.games where id = p_game_id for update;
  if not found then raise exception 'game_not_found'; end if;
  if game.status = 'cancelled' or game.ends_at <= now() then raise exception 'game_not_open'; end if;
  if game.starts_at > now() + interval '24 hours' then raise exception 'too_early'; end if;
  update public.game_players set confirmed_at = now() where game_id = p_game_id and user_id = auth.uid() and status = 'in';
  if not found then raise exception 'not_in_game'; end if;
  if game.host_id = auth.uid() then update public.games set status = 'confirmed' where id = p_game_id; end if;
end $$;

create function public.cancel_game(p_game_id uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare game public.games;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into game from public.games where id = p_game_id for update;
  if not found then raise exception 'game_not_found'; end if;
  if game.host_id is distinct from auth.uid() and not private.is_admin() then raise exception 'not_your_game'; end if;
  if game.status = 'cancelled' or game.ends_at <= now() then raise exception 'game_not_open'; end if;
  perform private.call_off(p_game_id, private.clean_text(p_reason), auth.uid());
end $$;

create function public.stop_run(p_run_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.runs where id = p_run_id and (host_id = auth.uid() or private.is_admin())) then raise exception 'not_your_game'; end if;
  perform private.end_run(p_run_id, 'The weekly run has ended.', auth.uid());
end $$;

create function public.post_update(p_game_id uuid, p_kind text) returns void
language plpgsql security definer set search_path = '' as $$
declare game public.games; words text;
begin
  perform private.require_player();
  select * into game from public.games where id = p_game_id;
  if not found or not exists (select 1 from public.game_players where game_id = p_game_id and user_id = auth.uid() and status = 'in') then raise exception 'not_in_game'; end if;
  if game.status = 'cancelled' or game.ends_at <= now() then raise exception 'game_not_open'; end if;
  if (select count(*) from public.game_updates where game_id = p_game_id and user_id = auth.uid()) >= 5 then raise exception 'too_many_updates'; end if;
  insert into public.game_updates (game_id, user_id, kind) values (p_game_id, auth.uid(), p_kind);
  -- Only the host's messages alert people. Everyone's show on the game page.
  if game.host_id = auth.uid() then
    words := case p_kind when 'running_late' then 'The host is running late.' when 'on_my_way' then 'The host is on the way.'
      when 'bringing_ball' then 'The host is bringing a ball.' when 'court_busy' then 'The court is busy right now.'
      when 'starting_now' then 'The game is starting now.' else 'The host needs more players.' end;
    perform private.notify(p.user_id, 'host_update', private.game_name(p_game_id), words, p_game_id, true)
    from public.game_players p where p.game_id = p_game_id and p.status = 'in' and p.user_id <> auth.uid();
  end if;
end $$;

-- ── Timed checks ────────────────────────────────────────────────────────────

create function private.run_game_checks() returns void
language plpgsql security definer set search_path = '' as $$
declare game public.games; swaps int;
begin
  -- Three hours before: ask everyone In or Out.
  for game in select * from public.games
    where status <> 'cancelled' and asked_at is null and starts_at > now() and starts_at <= now() + interval '3 hours' for update skip locked
  loop
    update public.games set asked_at = now() where id = game.id;
    perform private.notify(p.user_id, 'confirm', case when p.user_id = game.host_id then 'Is your game on?' else 'Still in?' end,
      private.game_name(game.id) || '. Tap In or Out.', game.id, true)
    from public.game_players p where p.game_id = game.id and p.status = 'in' and p.confirmed_at is null;
  end loop;

  -- Two hours before: people who did not answer go behind the waitlist, then
  -- the game goes ahead or is called off. Everyone gets most of an hour to answer.
  for game in select * from public.games
    where status <> 'cancelled' and checked_at is null and asked_at <= now() - interval '50 minutes'
      and starts_at > now() and starts_at <= now() + interval '2 hours' for update skip locked
  loop
    select least(game.players_waiting, count(*)) into swaps
    from public.game_players where game_id = game.id and status = 'in' and confirmed_at is null and user_id is distinct from game.host_id;
    update public.game_players set status = 'waiting', joined_at = clock_timestamp()
     where game_id = game.id and user_id in (
       select user_id from public.game_players
       where game_id = game.id and status = 'in' and confirmed_at is null and user_id is distinct from game.host_id
       order by joined_at desc limit swaps);
    perform private.fill_spots(game.id);
    update public.games set checked_at = now() where id = game.id returning * into game;
    if game.players_in < game.minimum_players then perform private.call_off(game.id, 'Not enough players.'); end if;
  end loop;
end $$;

/* Once a day, so weekly runs always have four weeks of dates. */
create function private.extend_runs() returns void
language sql security definer set search_path = '' as $$
  select private.add_run_dates(id) from public.runs where stopped_at is null
$$;

-- ── Access ──────────────────────────────────────────────────────────────────

alter table public.runs          enable row level security;
alter table public.games         enable row level security;
alter table public.game_players  enable row level security;
alter table public.game_updates  enable row level security;

grant execute on function
  public.host_game(uuid, text, timestamptz, timestamptz, int, int, text, text, int, boolean),
  public.join_game(uuid), public.leave_game(uuid), public.confirm_game(uuid), public.cancel_game(uuid, text),
  public.stop_run(uuid), public.post_update(uuid, text)
  to authenticated;
