-- The admin page. Every function refuses anyone who is not an admin.

create function private.require_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'admin_only'; end if;
end $$;

create function public.admin_home() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return jsonb_build_object(
    'drafts', coalesce((select jsonb_agg(jsonb_build_object('id', ver.id, 'gym_id', src.gym_id, 'gym', v.name, 'page_url', src.page_url, 'starts_on', ver.starts_on, 'ends_on', ver.ends_on,
        'confidence', ver.confidence, 'created_at', ver.created_at, 'sessions', (select count(*) from public.sessions s where s.schedule_version_id = ver.id)) order by ver.created_at)
      from public.schedule_versions ver join public.schedule_sources src on src.id = ver.source_id join public.venues v on v.id = src.gym_id where ver.status = 'draft'), '[]'),
    'reports', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'reason', r.reason, 'note', r.note, 'created_at', r.created_at, 'game_id', r.game_id,
        'game', private.game_name(r.game_id), 'game_note', g.note, 'person', p.first_name, 'person_suspended', p.suspended_at is not null,
        'earlier_reports', (select count(*) from public.reports o where o.person_id = r.person_id and o.id <> r.id)) order by r.created_at)
      from public.reports r left join public.games g on g.id = r.game_id left join public.profiles p on p.id = r.person_id where r.status = 'open'), '[]'),
    'corrections', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'note', c.note, 'created_at', c.created_at, 'venue_id', c.venue_id, 'venue', v.name,
        'session_id', c.session_id, 'session', s.title, 'on_date', c.on_date) order by c.created_at)
      from public.corrections c join public.venues v on v.id = c.venue_id left join public.sessions s on s.id = c.session_id where c.status = 'open'), '[]'),
    'gyms', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'town', v.town, 'status', v.status,
        'sessions', (select count(*) from public.sessions s where s.gym_id = v.id and s.status = 'published'),
        'oldest_check', (select min(s.last_verified_at) from public.sessions s where s.gym_id = v.id and s.status = 'published')) order by v.name)
      from public.gyms g join public.venues v on v.id = g.venue_id), '[]'));
end $$;

/* Everything the admin can edit about one gym or court. */
create function public.admin_venue(p_venue_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return (select to_jsonb(v) - 'location' || jsonb_build_object(
    'gym', (select to_jsonb(g) from public.gyms g where g.venue_id = v.id),
    'rules', (select to_jsonb(r) from public.entry_rules r where r.gym_id = v.id),
    'courts', coalesce((select jsonb_agg(jsonb_build_object('sport', c.sport, 'court_count', c.court_count)) from public.courts c where c.venue_id = v.id), '[]'),
    'versions', coalesce((select jsonb_agg(jsonb_build_object('id', ver.id, 'status', ver.status, 'page_url', src.page_url, 'starts_on', ver.starts_on, 'ends_on', ver.ends_on,
        'checked_at', (select min(s.last_verified_at) from public.sessions s where s.schedule_version_id = ver.id and s.status = 'published'),
        'sessions', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'sport', s.sport, 'title', s.title, 'space', s.space, 'weekday', s.weekday,
            'starts_local', to_char(s.starts_local, 'HH24:MI'), 'ends_local', to_char(s.ends_local, 'HH24:MI')) order by s.weekday, s.starts_local)
          from public.sessions s where s.schedule_version_id = ver.id and s.status <> 'removed'), '[]')) order by ver.created_at desc)
      from public.schedule_versions ver join public.schedule_sources src on src.id = ver.source_id where src.gym_id = v.id and ver.status in ('draft', 'published')), '[]'))
    from public.venues v where v.id = p_venue_id);
end $$;

create function public.admin_save_venue(p_venue jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare venue uuid := (p_venue ->> 'id')::uuid; rules jsonb := p_venue -> 'rules'; court jsonb;
begin
  perform private.require_admin();
  if venue is null then
    insert into public.venues (name, kind, address, town, latitude, longitude, is_indoor, hosting_allowed, source, last_verified_at)
    values (trim(p_venue ->> 'name'), coalesce(p_venue ->> 'kind', 'other'), nullif(trim(p_venue ->> 'address'), ''), trim(p_venue ->> 'town'),
      (p_venue ->> 'latitude')::float8, (p_venue ->> 'longitude')::float8, (p_venue ->> 'is_indoor')::boolean, coalesce((p_venue ->> 'hosting_allowed')::boolean, true),
      case when p_venue ->> 'kind' in ('gym', 'rec_center') then 'gym' else 'manual' end, now())
    returning id into venue;
  else
    update public.venues set name = trim(p_venue ->> 'name'), kind = coalesce(p_venue ->> 'kind', kind), address = nullif(trim(p_venue ->> 'address'), ''), town = trim(p_venue ->> 'town'),
      latitude = (p_venue ->> 'latitude')::float8, longitude = (p_venue ->> 'longitude')::float8, is_indoor = (p_venue ->> 'is_indoor')::boolean,
      hosting_allowed = coalesce((p_venue ->> 'hosting_allowed')::boolean, hosting_allowed), status = coalesce(p_venue ->> 'status', status), last_verified_at = now()
    where id = venue;
    if not found then raise exception 'venue_not_available'; end if;
  end if;

  if p_venue ->> 'kind' in ('gym', 'rec_center') or p_venue -> 'gym' is not null and jsonb_typeof(p_venue -> 'gym') = 'object' then
    insert into public.gyms (venue_id, phone, website) values (venue, nullif(trim(p_venue -> 'gym' ->> 'phone'), ''), nullif(trim(p_venue -> 'gym' ->> 'website'), ''))
    on conflict (venue_id) do update set phone = excluded.phone, website = excluded.website;
    if jsonb_typeof(rules) = 'object' then
      insert into public.entry_rules (gym_id, who, price_cents, price_note, age_min, age_max, how_to_join, join_url)
      values (venue, coalesce(rules ->> 'who', 'unknown'), (rules ->> 'price_cents')::int, nullif(trim(rules ->> 'price_note'), ''), (rules ->> 'age_min')::int, (rules ->> 'age_max')::int,
        coalesce(rules ->> 'how_to_join', 'unknown'), nullif(trim(rules ->> 'join_url'), ''))
      on conflict (gym_id) do update set who = excluded.who, price_cents = excluded.price_cents, price_note = excluded.price_note, age_min = excluded.age_min,
        age_max = excluded.age_max, how_to_join = excluded.how_to_join, join_url = excluded.join_url;
    end if;
  end if;

  -- Courts from OpenStreetMap stay as they are. Only hand-entered ones are replaced.
  if jsonb_typeof(p_venue -> 'courts') = 'array' then
    delete from public.courts where venue_id = venue and source = 'manual';
    for court in select * from jsonb_array_elements(p_venue -> 'courts') loop
      insert into public.courts (venue_id, sport, court_count, source, last_verified_at)
      select venue, court ->> 'sport', (court ->> 'court_count')::int, 'manual', now()
      where not exists (select 1 from public.courts c where c.venue_id = venue and c.sport = court ->> 'sport');
    end loop;
  end if;
  return venue;
end $$;

/* Saves a schedule as a draft, new or changed. Nobody sees it until it is published. */
create function public.admin_save_draft(p_gym_id uuid, p_page_url text, p_starts_on date, p_ends_on date, p_sessions jsonb, p_version_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare source uuid; version uuid := p_version_id;
begin
  perform private.require_admin();
  if p_page_url !~* '^https?://' then raise exception 'link_needed'; end if;
  if p_starts_on is null then raise exception 'start_date_needed'; end if;
  select id into source from public.schedule_sources where gym_id = p_gym_id order by created_at limit 1;
  if not found then
    insert into public.schedule_sources (gym_id, page_url, kind) values (p_gym_id, trim(p_page_url), 'manual') returning id into source;
  else
    update public.schedule_sources set page_url = trim(p_page_url) where id = source;
  end if;
  if version is null then
    insert into public.schedule_versions (source_id, starts_on, ends_on) values (source, p_starts_on, p_ends_on) returning id into version;
  else
    update public.schedule_versions set starts_on = p_starts_on, ends_on = p_ends_on where id = version and source_id = source and status = 'draft';
    if not found then raise exception 'not_a_draft'; end if;
    delete from public.sessions where schedule_version_id = version;
  end if;
  insert into public.sessions (gym_id, schedule_version_id, sport, title, space, weekday, starts_local, ends_local, starts_on, ends_on, source_url)
  select p_gym_id, version, nullif(s.sport, ''), trim(s.title), nullif(trim(s.space), ''), s.weekday, s.starts_local, s.ends_local, p_starts_on, p_ends_on, trim(p_page_url)
  from jsonb_to_recordset(p_sessions) as s (sport text, title text, space text, weekday int, starts_local time, ends_local time);
  return version;
end $$;

/* The published schedule still matches the gym's page, so its checked date becomes today. */
create function public.admin_still_right(p_version_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  update public.sessions set last_verified_at = now() where schedule_version_id = p_version_id and status = 'published';
end $$;

/* One date only: cancelled, changed, or back to normal. The weekly time stays as it is. */
create function public.admin_change_date(p_session_id uuid, p_on_date date, p_kind text, p_starts time default null, p_ends time default null, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  delete from public.session_exceptions where session_id = p_session_id and on_date = p_on_date;
  if p_kind <> 'normal' then
    insert into public.session_exceptions (session_id, on_date, kind, new_starts_local, new_ends_local, reason) values (p_session_id, p_on_date, p_kind, p_starts, p_ends, p_reason);
  end if;
end $$;

create function public.admin_close_correction(p_id bigint, p_fixed boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  update public.corrections set status = case when p_fixed then 'fixed' else 'dismissed' end, reviewed_at = now() where id = p_id and status = 'open';
end $$;

/* Suspending someone also calls off the games they host. */
create function public.admin_close_report(p_id bigint, p_suspend boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare person uuid;
begin
  perform private.require_admin();
  update public.reports set status = case when p_suspend then 'acted' else 'dismissed' end, reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_id and status = 'open' returning person_id into person;
  if p_suspend and person is not null then
    update public.profiles set suspended_at = now() where id = person;
    perform private.end_run(id, 'Removed by Pick-Up.', person) from public.runs where host_id = person and stopped_at is null;
    perform private.call_off(id, 'Removed by Pick-Up.', person) from public.games where host_id = person and status <> 'cancelled' and starts_at > now();
  end if;
end $$;

grant execute on function
  public.admin_home(), public.admin_venue(uuid), public.admin_save_venue(jsonb), public.admin_save_draft(uuid, text, date, date, jsonb, uuid),
  public.admin_still_right(uuid), public.admin_change_date(uuid, date, text, time, time, text),
  public.admin_close_correction(bigint, boolean), public.admin_close_report(bigint, boolean)
  to authenticated;
