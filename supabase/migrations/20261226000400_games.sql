-- Games posted by players. The app cannot write these tables directly. It has
-- to go through the functions below, which check the rules.

create table public.games (
  id              uuid primary key default gen_random_uuid(),
  venue_id        uuid not null references public.venues (id),
  host_id         uuid references public.profiles (id) on delete set null,
  sport           text not null references public.sports (id),
  level           text not null default 'any' check (level in ('any', 'beginner', 'intermediate', 'advanced')),
  note            text check (char_length(note) <= 200),
  starts_at       timestamptz not null,
  ends_at         timestamptz not null check (ends_at > starts_at),
  player_limit    int not null default 10 check (player_limit between 2 and 40),
  minimum_players int not null default 2 check (minimum_players >= 2),
  players_in      int not null default 0,
  status          text not null default 'planned' check (status in ('planned', 'confirmed', 'cancelled')),
  cancel_reason   text check (char_length(cancel_reason) <= 200),
  created_at      timestamptz not null default now(),
  constraint minimum_fits_limit check (minimum_players <= player_limit)
);
create index games_upcoming on public.games (starts_at) where status <> 'cancelled';
create index games_venue on public.games (venue_id, starts_at);
create index games_host on public.games (host_id);

create table public.game_players (
  game_id   uuid not null references public.games (id) on delete cascade,
  user_id   uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default clock_timestamp(),
  primary key (game_id, user_id)
);
create index game_players_user on public.game_players (user_id);

create function private.count_players() returns trigger
language plpgsql security definer set search_path = '' as $$
declare target uuid := coalesce(new.game_id, old.game_id);
begin
  update public.games set players_in = (select count(*) from public.game_players where game_id = target) where id = target;
  return null;
end $$;
create trigger count_players after insert or delete on public.game_players
  for each row execute function private.count_players();

-- ── Actions ─────────────────────────────────────────────────────────────────

create function public.host_game(
  p_venue_id uuid, p_sport text, p_starts_at timestamptz, p_ends_at timestamptz,
  p_player_limit int default 10, p_minimum_players int default 2, p_level text default 'any', p_note text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me    uuid := private.require_player();
  venue public.venues;
  game  uuid;
begin
  select * into venue from public.venues where id = p_venue_id;
  if not found or venue.status <> 'active' then raise exception 'venue_not_available'; end if;
  if not venue.hosting_allowed then raise exception 'hosting_not_allowed'; end if;
  if p_starts_at < now() then raise exception 'start_in_past'; end if;
  if p_starts_at > now() + interval '28 days' then raise exception 'too_far_ahead'; end if;
  if p_ends_at - p_starts_at not between interval '30 minutes' and interval '6 hours' then raise exception 'bad_times'; end if;

  insert into public.games (venue_id, host_id, sport, starts_at, ends_at, player_limit, minimum_players, level, note)
  values (p_venue_id, me, p_sport, p_starts_at, p_ends_at, p_player_limit, p_minimum_players, p_level, nullif(trim(p_note), ''))
  returning id into game;
  insert into public.game_players (game_id, user_id) values (game, me);
  return game;
end $$;

create function public.join_game(p_game_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me   uuid := private.require_player();
  game public.games;
begin
  -- Locking the game means two people cannot take the last spot together.
  select * into game from public.games where id = p_game_id for update;
  if not found then raise exception 'game_not_found'; end if;
  if game.status = 'cancelled' or game.ends_at <= now() then raise exception 'game_not_open'; end if;
  if exists (select 1 from public.game_players where game_id = p_game_id and user_id = me) then return; end if;
  if game.players_in >= game.player_limit then raise exception 'game_full'; end if;
  insert into public.game_players (game_id, user_id) values (p_game_id, me);
end $$;

create function public.leave_game(p_game_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare game public.games;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into game from public.games where id = p_game_id for update;
  if not found then raise exception 'game_not_found'; end if;
  if game.host_id = auth.uid() then raise exception 'host_cannot_leave'; end if;
  delete from public.game_players where game_id = p_game_id and user_id = auth.uid();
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
  update public.games set status = 'cancelled', cancel_reason = nullif(trim(p_reason), '') where id = p_game_id;
end $$;

-- ── Reads that depend on who is asking ──────────────────────────────────────

create function public.my_games() returns table (
  game_id uuid, is_host boolean, venue_id uuid, venue_name text, town text, sport text, level text, note text,
  starts_at timestamptz, ends_at timestamptz, player_limit int, minimum_players int, players_in int, status text, cancel_reason text
) language sql stable security definer set search_path = '' as $$
  select g.id, g.host_id is not distinct from auth.uid(), v.id, v.name, v.town, g.sport, g.level, g.note,
         g.starts_at, g.ends_at, g.player_limit, g.minimum_players, g.players_in, g.status, g.cancel_reason
  from public.game_players p
  join public.games g on g.id = p.game_id
  join public.venues v on v.id = g.venue_id
  where p.user_id = auth.uid() and g.ends_at > now()
  order by g.starts_at
$$;

/* First names and photos, only for people in the same game. */
create function public.game_roster(p_game_id uuid) returns table (first_name text, photo_url text, is_host boolean)
language sql stable security definer set search_path = '' as $$
  select pr.first_name, pr.photo_url, g.host_id is not distinct from pr.id
  from public.game_players p
  join public.profiles pr on pr.id = p.user_id
  join public.games g on g.id = p.game_id
  where p.game_id = p_game_id
    and exists (select 1 from public.game_players mine where mine.game_id = p_game_id and mine.user_id = auth.uid())
  order by p.joined_at
$$;

-- ── Access ──────────────────────────────────────────────────────────────────

alter table public.games        enable row level security;
alter table public.game_players enable row level security;

-- Every column except host_id, so nobody can trace games back to an account.
grant select (id, venue_id, sport, level, note, starts_at, ends_at, player_limit, minimum_players, players_in, status, cancel_reason, created_at)
  on public.games to anon, authenticated;
create policy "anyone reads games at active venues" on public.games for select to anon, authenticated
  using (exists (select 1 from public.venues v where v.id = venue_id));

grant execute on function
  public.host_game(uuid, text, timestamptz, timestamptz, int, int, text, text),
  public.join_game(uuid), public.leave_game(uuid), public.cancel_game(uuid, text), public.my_games(), public.game_roster(uuid)
  to authenticated;
