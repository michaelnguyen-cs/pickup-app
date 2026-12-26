-- Loads courts from OpenStreetMap. Only the server can call it (scripts/import-courts.ts).
-- Running it again adds what is new and never undoes an admin's edits.

create function public.import_courts(p_places jsonb) returns table (added int, already_here int, courts_added int, too_close jsonb)
language plpgsql security definer set search_path = '' as $$
declare
  place jsonb; court jsonb; venue uuid; twin text; n int;
begin
  added := 0; already_here := 0; courts_added := 0; too_close := '[]';
  for place in select * from jsonb_array_elements(p_places) loop
    select id into venue from public.venues where source = 'osm' and source_id = place ->> 'source_id';
    if found then
      already_here := already_here + 1;
    else
      -- Something we entered by hand is already here, so leave it for a person to decide.
      select v.name into twin from public.venues v
      where v.source <> 'osm' and extensions.st_dwithin(v.location,
        extensions.st_setsrid(extensions.st_makepoint((place ->> 'longitude')::float8, (place ->> 'latitude')::float8), 4326)::extensions.geography, 100) limit 1;
      if found then
        too_close := too_close || jsonb_build_object('osm', place ->> 'name', 'source_id', place ->> 'source_id', 'ours', twin);
        continue;
      end if;
      insert into public.venues (name, kind, town, state, latitude, longitude, is_indoor, hosting_allowed, source, source_id)
      values (place ->> 'name', place ->> 'kind', place ->> 'town', place ->> 'state', (place ->> 'latitude')::float8, (place ->> 'longitude')::float8,
        (place ->> 'is_indoor')::boolean, (place ->> 'hosting_allowed')::boolean, 'osm', place ->> 'source_id')
      returning id into venue;
      added := added + 1;
    end if;
    for court in select * from jsonb_array_elements(place -> 'courts') loop
      insert into public.courts (venue_id, sport, court_count, surface, has_lights, source, source_id)
      values (venue, court ->> 'sport', (court ->> 'court_count')::int, court ->> 'surface', (court ->> 'has_lights')::boolean, 'osm', place ->> 'source_id')
      on conflict (source, source_id, sport) do nothing;
      get diagnostics n = row_count;
      courts_added := courts_added + n;
    end loop;
  end loop;
  return next;
end $$;
