-- Turns weekly sessions into dated ones. This is what the Today list and the
-- map read, so every rule about what may be shown lives here.

-- On these dates a normal schedule may not hold, so the app says "Call ahead".
create table public.holidays (
  state     text not null default 'MA',
  name      text not null,
  starts_on date not null,
  ends_on   date not null check (ends_on >= starts_on),
  primary key (state, starts_on, name)
);
insert into public.holidays (name, starts_on, ends_on) values
  ('Holiday week', '2026-12-24', '2027-01-01'), ('Martin Luther King Jr. Day', '2027-01-18', '2027-01-18'),
  ('February vacation week', '2027-02-15', '2027-02-19'), ('April vacation week', '2027-04-19', '2027-04-23'),
  ('Memorial Day', '2027-05-31', '2027-05-31'), ('Juneteenth', '2027-06-18', '2027-06-19'), ('Independence Day', '2027-07-04', '2027-07-05'),
  ('Labor Day', '2027-09-06', '2027-09-06'), ('Indigenous Peoples'' Day', '2027-10-11', '2027-10-11'), ('Veterans Day', '2027-11-11', '2027-11-11'),
  ('Thanksgiving', '2027-11-25', '2027-11-26'), ('Holiday week', '2027-12-24', '2028-01-01');
alter table public.holidays enable row level security;

create function public.upcoming_sessions(
  p_from timestamptz, p_to timestamptz, p_sports text[] default null, p_include_open_gym boolean default true,
  p_south double precision default null, p_west double precision default null,
  p_north double precision default null, p_east double precision default null,
  p_gym_id uuid default null
) returns table (
  session_id uuid, gym_id uuid, venue_name text, town text, latitude double precision, longitude double precision, is_indoor boolean,
  sport text, title text, space text, on_date date, starts_at timestamptz, ends_at timestamptz,
  who text, price_cents int, price_note text, age_min int, age_max int, how_to_join text, join_url text,
  source_url text, last_verified_at timestamptz, needs_recheck boolean, call_ahead text
) language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare forever constant date := date '9999-12-31';
begin
  if p_to <= p_from then raise exception 'bad_times'; end if;
  if p_to - p_from > interval '31 days' then raise exception 'range_too_long'; end if;

  return query
  with live as (
    select s.*, v.name as venue_name, v.town, v.latitude, v.longitude, v.is_indoor, v.state, g.time_zone,
           ver.source_id, ver.starts_on as version_from, coalesce(ver.ends_on, forever) as version_to, ver.reviewed_at
    from public.sessions s
    join public.gyms g on g.venue_id = s.gym_id
    join public.venues v on v.id = g.venue_id and v.status = 'active'
    left join public.schedule_versions ver on ver.id = s.schedule_version_id
    where s.status = 'published'
      and s.last_verified_at > now() - interval '45 days'
      and (p_gym_id is null or s.gym_id = p_gym_id)
      and (p_sports is null or s.sport = any (p_sports) or (s.sport is null and p_include_open_gym))
      and (p_south is null or (v.latitude between p_south and p_north and v.longitude between p_west and p_east))
  ),
  dated as (
    select l.*, day.on_date
    from live l
    -- One day early, for sessions that run past midnight.
    cross join lateral (
      select (p_from at time zone l.time_zone)::date - 1 + n as on_date
      from generate_series(0, (p_to at time zone l.time_zone)::date - (p_from at time zone l.time_zone)::date + 1) as n
    ) day
    where extract(dow from day.on_date) = l.weekday
      and day.on_date between l.starts_on and coalesce(l.ends_on, forever)
      and (l.version_from is null or day.on_date between l.version_from and l.version_to)
      and (l.season_start_month is null or case
            when l.season_start_month <= l.season_end_month
              then extract(month from day.on_date) between l.season_start_month and l.season_end_month
            else extract(month from day.on_date) >= l.season_start_month or extract(month from day.on_date) <= l.season_end_month
          end)
      -- When two published schedules from one source cover a date, the one for
      -- the shorter period wins, so a holiday week replaces the normal one.
      and not exists (
        select 1 from public.schedule_versions other
        where other.source_id = l.source_id and other.id <> l.schedule_version_id and other.status = 'published'
          and day.on_date between other.starts_on and coalesce(other.ends_on, forever)
          and (coalesce(other.ends_on, forever) - other.starts_on < l.version_to - l.version_from
               or (coalesce(other.ends_on, forever) - other.starts_on = l.version_to - l.version_from and other.reviewed_at > l.reviewed_at))
      )
  ),
  timed as (
    select d.*, coalesce(x.new_starts_local, d.starts_local) as from_local, coalesce(x.new_ends_local, d.ends_local) as to_local
    from dated d
    left join public.session_exceptions x on x.session_id = d.id and x.on_date = d.on_date
    where x.kind is distinct from 'cancelled'
  ),
  placed as (
    select t.*,
           (t.on_date + t.from_local) at time zone t.time_zone as starts_at,
           (t.on_date + case when t.to_local < t.from_local then 1 else 0 end + t.to_local) at time zone t.time_zone as ends_at
    from timed t
  )
  select p.id, p.gym_id, p.venue_name, p.town, p.latitude, p.longitude, p.is_indoor,
         p.sport, p.title, p.space, p.on_date, p.starts_at, p.ends_at,
         coalesce(nullif(own.who, 'unknown'), gym.who, 'unknown'),
         coalesce(own.price_cents, gym.price_cents),
         coalesce(own.price_note, gym.price_note),
         coalesce(own.age_min, gym.age_min),
         coalesce(own.age_max, gym.age_max),
         coalesce(nullif(own.how_to_join, 'unknown'), gym.how_to_join, 'unknown'),
         coalesce(own.join_url, gym.join_url),
         p.source_url, p.last_verified_at, p.last_verified_at < now() - interval '21 days',
         -- A schedule for two weeks or less was made for those dates, so trust it.
         case when p.version_to - p.version_from > 14 or p.version_from is null then
           (select h.name from public.holidays h where h.state = p.state and p.on_date between h.starts_on and h.ends_on limit 1) end
  from placed p
  left join public.entry_rules own on own.session_id = p.id
  left join public.entry_rules gym on gym.gym_id = p.gym_id
  where p.ends_at > p_from and p.starts_at < p_to
  order by p.starts_at, p.venue_name, p.id
  limit 1000;
end $$;

grant execute on function public.upcoming_sessions(timestamptz, timestamptz, text[], boolean, double precision, double precision, double precision, double precision, uuid)
  to anon, authenticated;
grant select on public.holidays to anon, authenticated;
create policy "anyone reads holidays" on public.holidays for select to anon, authenticated using (true);
