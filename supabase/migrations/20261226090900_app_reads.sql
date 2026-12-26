-- What each screen reads. One call per screen, and blocked people never see
-- each other's games in any of them.

/* The Today list and the map: gym sessions, players' games, and courts where people are now. */
create function public.whats_on(
  p_from timestamptz, p_to timestamptz, p_sports text[] default null, p_venue_id uuid default null,
  p_south double precision default null, p_west double precision default null,
  p_north double precision default null, p_east double precision default null
) returns table (
  kind text, id uuid, on_date date, venue_id uuid, venue_name text, town text, latitude double precision, longitude double precision,
  is_indoor boolean, time_zone text, sport text, title text, space text, starts_at timestamptz, ends_at timestamptz, state text, people_here int,
  who text, price_cents int, price_note text, age_min int, age_max int, how_to_join text, join_url text, source_url text,
  last_verified_at timestamptz, needs_recheck boolean, call_ahead text, reported_closed boolean,
  run_id uuid, level text, players_in int, player_limit int, total bigint
) language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_to - p_from > interval '8 days' then raise exception 'range_too_long'; end if;
  return query
  with area as (
    select v.* from public.venues v
    where v.status = 'active' and (p_venue_id is null or v.id = p_venue_id)
      and (p_south is null or (v.latitude between p_south and p_north and v.longitude between p_west and p_east))
  ),
  gym_time as (
    select s.*, private.people_here(s.gym_id, s.sport) as here, private.reported_closed(s.session_id, s.on_date) as closed
    from public.upcoming_sessions(p_from, p_to, p_sports, true, p_south, p_west, p_north, p_east, p_venue_id) s
  ),
  played as (
    select g.*, private.people_here(g.venue_id, g.sport) as here
    from public.games g
    where g.status <> 'cancelled' and g.ends_at > p_from and g.starts_at < p_to and g.venue_id in (select id from area)
      and (p_sports is null or g.sport = any (p_sports)) and not private.is_blocked(g.host_id)
  ),
  walk_ups as (
    select a.id as venue_id, c.sport, count(*)::int as here, min(c.created_at) as since, max(c.expires_at) as until
    from public.check_ins c join area a on a.id = c.venue_id
    where c.is_here and c.expires_at > now() and now() between p_from and p_to and (p_sports is null or c.sport = any (p_sports))
      and not exists (select 1 from played p where p.venue_id = a.id and p.sport = c.sport and now() between p.starts_at - interval '30 minutes' and p.ends_at)
      and not exists (select 1 from gym_time t where t.gym_id = a.id and (t.sport = c.sport or t.sport is null) and now() between t.starts_at - interval '30 minutes' and t.ends_at)
    group by a.id, c.sport having count(*) >= 2
  ),
  everything as (
    select 'session' as kind, t.session_id as id, t.on_date, t.gym_id as venue_id, t.venue_name, t.town, t.latitude, t.longitude, t.is_indoor,
      private.time_zone_of(t.gym_id) as time_zone, t.sport, t.title, t.space, t.starts_at, t.ends_at,
      case when t.here >= 2 and not t.closed and now() between t.starts_at - interval '30 minutes' and t.ends_at then 'live' else 'scheduled' end as state,
      t.here, t.who, t.price_cents, t.price_note, t.age_min, t.age_max, t.how_to_join, t.join_url, t.source_url, t.last_verified_at, t.needs_recheck,
      t.call_ahead, t.closed, null::uuid as run_id, null::text as level, null::int as players_in, null::int as player_limit
    from gym_time t
    union all
    select 'game', p.id, p.on_date, a.id, a.name, a.town, a.latitude, a.longitude, a.is_indoor, p.time_zone, p.sport,
      case when p.run_id is null then 'Hosted game' else 'Weekly run' end, null, p.starts_at, p.ends_at,
      case when p.here >= 2 and now() between p.starts_at - interval '30 minutes' and p.ends_at then 'live' else p.status end,
      p.here, 'anyone', p.cost_cents, null, 18, null, 'sign_up', null, null, null, false, null, false, p.run_id, p.level, p.players_in, p.player_limit
    from played p join area a on a.id = p.venue_id
    union all
    select 'court', a.id, (now() at time zone private.time_zone_of(a.id))::date, a.id, a.name, a.town, a.latitude, a.longitude, a.is_indoor,
      private.time_zone_of(a.id), w.sport, 'People playing now', null, w.since, w.until, 'live', w.here,
      'unknown', null, null, null, null, 'walk_in', null, null, null, false, null, false, null, null, null, null
    from walk_ups w join area a on a.id = w.venue_id
  )
  select e.*, count(*) over () from everything e order by e.starts_at, e.venue_name, e.title, e.id limit 200;
end $$;

create function public.venue_page(p_venue_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', v.id, 'name', v.name, 'kind', v.kind, 'address', v.address, 'town', v.town, 'latitude', v.latitude, 'longitude', v.longitude,
    'is_indoor', v.is_indoor, 'hosting_allowed', v.hosting_allowed, 'source', v.source, 'last_verified_at', v.last_verified_at,
    'time_zone', private.time_zone_of(v.id),
    'gym', (select jsonb_build_object('phone', g.phone, 'website', g.website, 'claimed_at', g.claimed_at) from public.gyms g where g.venue_id = v.id),
    'rules', (select to_jsonb(r) - 'id' - 'gym_id' - 'session_id' - 'created_at' from public.entry_rules r where r.gym_id = v.id),
    'courts', coalesce((select jsonb_agg(jsonb_build_object('sport', c.sport, 'court_count', c.court_count, 'surface', c.surface, 'has_lights', c.has_lights) order by s.sort_order)
                        from public.courts c join public.sports s on s.id = c.sport where c.venue_id = v.id), '[]'),
    'people_here', private.people_here(v.id, null),
    'following', exists (select 1 from public.follows f where f.venue_id = v.id and f.user_id = auth.uid()),
    'week', coalesce((select jsonb_agg(to_jsonb(w) order by w.starts_at) from public.whats_on(now(), now() + interval '7 days', null, v.id) w), '[]'))
  from public.venues v where v.id = p_venue_id and v.status = 'active'
$$;

/* Names and messages only reach people in the game. Null when it does not exist or there is a block. */
create function public.game_page(p_game_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', g.id, 'sport', g.sport, 'level', g.level, 'note', g.note, 'cost_cents', g.cost_cents, 'starts_at', g.starts_at, 'ends_at', g.ends_at,
    'time_zone', g.time_zone, 'player_limit', g.player_limit, 'minimum_players', g.minimum_players, 'players_in', g.players_in,
    'players_waiting', g.players_waiting, 'status', g.status, 'cancel_reason', g.cancel_reason, 'asked', g.asked_at is not null,
    'venue_id', v.id, 'venue_name', v.name, 'town', v.town, 'address', v.address, 'latitude', v.latitude, 'longitude', v.longitude, 'is_indoor', v.is_indoor,
    'people_here', private.people_here(v.id, g.sport),
    'run_id', case when r.stopped_at is null then g.run_id end,
    'following_run', exists (select 1 from public.follows f where f.run_id = g.run_id and f.user_id = auth.uid()),
    'next_dates', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'starts_at', n.starts_at, 'players_in', n.players_in) order by n.starts_at)
      from public.games n where n.run_id = g.run_id and n.id <> g.id and n.status <> 'cancelled' and n.starts_at > now()), '[]'),
    'host_name', case when auth.uid() is not null then (select first_name from public.profiles where id = g.host_id) end,
    'is_host', g.host_id is not distinct from auth.uid() and auth.uid() is not null,
    'my_status', mine.status, 'my_answer', mine.confirmed_at is not null,
    'my_place', case when mine.status = 'waiting' then
      (select count(*) from public.game_players w where w.game_id = g.id and w.status = 'waiting' and w.joined_at <= mine.joined_at) end,
    'players', case when mine.status is not null then (select jsonb_agg(jsonb_build_object('id', p.user_id, 'first_name', pr.first_name, 'status', p.status,
        'confirmed', p.confirmed_at is not null, 'is_host', p.user_id is not distinct from g.host_id, 'is_me', p.user_id = auth.uid()) order by p.status, p.joined_at)
      from public.game_players p join public.profiles pr on pr.id = p.user_id where p.game_id = g.id and p.status <> 'out') end,
    'updates', case when mine.status is not null then coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'kind', u.kind, 'first_name', pr.first_name,
        'is_host', u.user_id is not distinct from g.host_id, 'created_at', u.created_at) order by u.id desc)
      from public.game_updates u join public.profiles pr on pr.id = u.user_id where u.game_id = g.id), '[]') end)
  from public.games g
  join public.venues v on v.id = g.venue_id
  left join public.runs r on r.id = g.run_id
  left join public.game_players mine on mine.game_id = g.id and mine.user_id = auth.uid() and mine.status <> 'out'
  where g.id = p_game_id and v.status = 'active' and not private.is_blocked(g.host_id)
$$;

create function public.my_games() returns table (
  game_id uuid, is_host boolean, my_status text, my_answer boolean, asked boolean, run_id uuid, venue_id uuid, venue_name text, town text, sport text,
  level text, starts_at timestamptz, ends_at timestamptz, time_zone text, player_limit int, players_in int, players_waiting int, status text, cancel_reason text
) language sql stable security definer set search_path = '' as $$
  select g.id, g.host_id is not distinct from auth.uid(), p.status, p.confirmed_at is not null, g.asked_at is not null, g.run_id, v.id, v.name, v.town, g.sport,
         g.level, g.starts_at, g.ends_at, g.time_zone, g.player_limit, g.players_in, g.players_waiting, g.status, g.cancel_reason
  from public.game_players p
  join public.games g on g.id = p.game_id
  join public.venues v on v.id = g.venue_id
  where p.user_id = auth.uid() and p.status <> 'out' and g.ends_at > now()
  order by g.starts_at
$$;

create function public.my_follows() returns table (venue_id uuid, run_id uuid, name text, detail text, next_game_id uuid)
language sql stable security definer set search_path = '' as $$
  select f.venue_id, f.run_id, v.name, case when r.id is null then v.town else s.name || ', ' || to_char(date '2027-01-03' + r.weekday, 'FMDay') || 's at ' || to_char(r.starts_local, 'FMHH12:MI AM') end,
    (select g.id from public.games g where g.run_id = r.id and g.status <> 'cancelled' and g.starts_at > now() order by g.starts_at limit 1)
  from public.follows f
  left join public.runs r on r.id = f.run_id
  left join public.sports s on s.id = r.sport
  join public.venues v on v.id = coalesce(f.venue_id, r.venue_id)
  where f.user_id = auth.uid() and r.stopped_at is null and not private.is_blocked(r.host_id)
  order by v.name
$$;

create function public.my_profile() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'first_name', p.first_name, 'home_town', p.home_town, 'sports', p.sports, 'is_adult', p.adult_confirmed_at is not null,
    'is_suspended', p.suspended_at is not null, 'is_admin', private.is_admin(), 'alert_games', p.alert_games, 'alert_follows', p.alert_follows)
  from public.profiles p where p.id = auth.uid()
$$;

create function public.save_profile(p_first_name text, p_sports text[] default null, p_home_town text default null, p_alert_games boolean default null, p_alert_follows boolean default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if private.clean_text(p_first_name) is null then raise exception 'name_needed'; end if;
  update public.profiles set first_name = private.clean_text(p_first_name), sports = coalesce(p_sports, sports), home_town = coalesce(p_home_town, home_town),
    alert_games = coalesce(p_alert_games, alert_games), alert_follows = coalesce(p_alert_follows, alert_follows)
  where id = auth.uid();
end $$;

/* Search by name or town. Nearest first when the caller says where they are. */
create function public.find_places(
  p_query text default '', p_sport text default null, p_latitude double precision default null, p_longitude double precision default null, p_can_host boolean default false
) returns table (id uuid, name text, town text, kind text, latitude double precision, longitude double precision, is_indoor boolean, hosting_allowed boolean, sports text[], meters double precision)
language sql stable security definer set search_path = '' as $$
  with here as (select extensions.st_setsrid(extensions.st_makepoint(p_longitude, p_latitude), 4326)::extensions.geography as spot)
  select v.id, v.name, v.town, v.kind, v.latitude, v.longitude, v.is_indoor, v.hosting_allowed,
    array(select distinct c.sport from public.courts c where c.venue_id = v.id order by 1),
    case when p_latitude is not null and p_longitude is not null then extensions.st_distance(v.location, here.spot) end as meters
  from public.venues v cross join here
  where v.status = 'active' and (not p_can_host or v.hosting_allowed)
    and (v.name || ' ' || v.town) ilike '%' || regexp_replace(trim(p_query), '([\\%_])', '\\\1', 'g') || '%'
    and (p_sport is null or exists (select 1 from public.courts c where c.venue_id = v.id and c.sport = p_sport) or not exists (select 1 from public.courts c where c.venue_id = v.id))
  order by meters nulls last, v.name limit 30
$$;

/* Towns that have at least one place, for people who do not share their location. */
create function public.find_towns(p_query text default '') returns table (town text, state text, latitude double precision, longitude double precision, places bigint)
language sql stable security definer set search_path = '' as $$
  select v.town, v.state, avg(v.latitude), avg(v.longitude), count(*) from public.venues v
  where v.status = 'active' and v.town ilike regexp_replace(trim(p_query), '([\\%_])', '\\\1', 'g') || '%'
  group by v.town, v.state order by count(*) desc, v.town limit 12
$$;

create function public.courts_in_view(p_south double precision, p_west double precision, p_north double precision, p_east double precision, p_sports text[] default null)
returns table (venue_id uuid, name text, town text, latitude double precision, longitude double precision, sports text[])
language sql stable security definer set search_path = '' as $$
  select v.id, v.name, v.town, v.latitude, v.longitude, array_agg(distinct c.sport order by c.sport)
  from public.venues v join public.courts c on c.venue_id = v.id
  where v.status = 'active' and v.latitude between p_south and p_north and v.longitude between p_west and p_east
    and (p_sports is null or c.sport = any (p_sports))
  group by v.id order by v.name limit 200
$$;

grant execute on function
  public.whats_on(timestamptz, timestamptz, text[], uuid, double precision, double precision, double precision, double precision),
  public.venue_page(uuid), public.game_page(uuid), public.find_towns(text),
  public.find_places(text, text, double precision, double precision, boolean),
  public.courts_in_view(double precision, double precision, double precision, double precision, text[])
  to anon, authenticated;
grant execute on function public.my_games(), public.my_follows(), public.my_profile(), public.save_profile(text, text[], text, boolean, boolean) to authenticated;
revoke update on public.profiles from authenticated;
drop policy "people edit their own profile" on public.profiles;
