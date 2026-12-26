-- Venues, courts, gyms and who can get in.
-- Unknown stays null or 'unknown'. Never guess indoor, lights or price.

create table public.venues (
  id               uuid primary key default gen_random_uuid(),
  name             text not null check (char_length(name) between 1 and 120),
  kind             text not null default 'other' check (kind in ('park', 'school', 'gym', 'rec_center', 'college', 'other')),
  address          text,
  town             text not null,
  state            text not null default 'MA' check (state ~ '^[A-Z]{2}$'),
  latitude         double precision not null check (latitude between -90 and 90),
  longitude        double precision not null check (longitude between -180 and 180),
  location         extensions.geography (point, 4326) generated always as
                     (extensions.st_setsrid(extensions.st_makepoint(longitude, latitude), 4326)::extensions.geography) stored,
  is_indoor        boolean,
  hosting_allowed  boolean not null default true,
  status           text not null default 'active' check (status in ('active', 'hidden', 'closed')),
  source           text not null check (source in ('osm', 'manual', 'gym')),
  source_id        text,
  last_verified_at timestamptz,
  created_at       timestamptz not null default now(),
  unique (source, source_id)
);
comment on table public.venues is 'Rows with source osm come from OpenStreetMap (ODbL). Keep other data out of them so this list can be published.';
create index venues_location on public.venues using gist (location);

create table public.courts (
  id               uuid primary key default gen_random_uuid(),
  venue_id         uuid not null references public.venues (id) on delete cascade,
  sport            text not null references public.sports (id),
  court_count      int check (court_count between 1 and 60),
  surface          text,
  has_lights       boolean,
  source           text not null check (source in ('osm', 'manual', 'gym')),
  source_id        text,
  last_verified_at timestamptz,
  created_at       timestamptz not null default now(),
  unique (source, source_id, sport)
);
create index courts_venue on public.courts (venue_id);

create table public.gyms (
  venue_id   uuid primary key references public.venues (id) on delete cascade,
  phone      text,
  website    text,
  time_zone  text not null default 'America/New_York'
             check ((timestamp '2027-01-01' at time zone time_zone) is not null),
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.venues enable row level security;
alter table public.courts enable row level security;
alter table public.gyms   enable row level security;

grant select on public.venues, public.courts, public.gyms to anon, authenticated;
create policy "anyone reads active venues" on public.venues for select to anon, authenticated using (status = 'active');
create policy "anyone reads courts at active venues" on public.courts for select to anon, authenticated
  using (exists (select 1 from public.venues v where v.id = venue_id));
create policy "anyone reads active gyms" on public.gyms for select to anon, authenticated
  using (exists (select 1 from public.venues v where v.id = venue_id));
