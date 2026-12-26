-- Gym schedules: where they come from, each version we read, and the weekly
-- sessions inside. Nothing a machine reads is public until an admin approves it.

create table public.schedule_sources (
  id              uuid primary key default gen_random_uuid(),
  gym_id          uuid not null references public.gyms (venue_id) on delete cascade,
  page_url        text not null,
  kind            text not null check (kind in ('web_page', 'pdf', 'image', 'calendar', 'manual')),
  permission      text not null default 'not_asked' check (permission in ('not_asked', 'asked', 'allowed', 'refused')),
  fingerprint     text,
  last_checked_at timestamptz,
  last_changed_at timestamptz,
  created_at      timestamptz not null default now()
);
comment on column public.schedule_sources.page_url is 'The page that links to the schedule, not the file, because file names change each season.';
create index schedule_sources_gym on public.schedule_sources (gym_id);

create table public.schedule_versions (
  id             uuid primary key default gen_random_uuid(),
  source_id      uuid not null references public.schedule_sources (id) on delete cascade,
  file_path      text,
  extracted_text text,
  extracted_rows jsonb,
  starts_on      date,
  ends_on        date check (ends_on >= starts_on),
  confidence     int check (confidence between 0 and 100),
  status         text not null default 'draft' check (status in ('draft', 'published', 'rejected', 'replaced')),
  reject_reason  text,
  reviewed_by    uuid references public.profiles (id) on delete set null,
  reviewed_at    timestamptz,
  created_at     timestamptz not null default now(),
  constraint published_versions_have_dates check (status <> 'published' or (starts_on is not null and reviewed_at is not null))
);
create index schedule_versions_source on public.schedule_versions (source_id, status);

create table public.sessions (
  id                  uuid primary key default gen_random_uuid(),
  gym_id              uuid not null references public.gyms (venue_id) on delete cascade,
  schedule_version_id uuid references public.schedule_versions (id) on delete cascade,
  sport               text references public.sports (id),
  title               text not null check (char_length(title) between 1 and 80),
  space               text,
  weekday             int  not null check (weekday between 0 and 6),
  starts_local        time not null,
  ends_local          time not null check (ends_local <> starts_local),
  starts_on           date not null,
  ends_on             date check (ends_on >= starts_on),
  season_start_month  int check (season_start_month between 1 and 12),
  season_end_month    int check (season_end_month between 1 and 12),
  status              text not null default 'draft' check (status in ('draft', 'published', 'removed')),
  source_url          text,
  last_verified_at    timestamptz,
  created_at          timestamptz not null default now(),
  constraint season_has_both_months check ((season_start_month is null) = (season_end_month is null)),
  constraint published_sessions_are_sourced check (status <> 'published' or (source_url is not null and last_verified_at is not null))
);
comment on column public.sessions.sport is 'Null means open gym with no sport named.';
comment on column public.sessions.weekday is '0 is Sunday, 6 is Saturday, in the gym''s own time.';
comment on column public.sessions.ends_local is 'Earlier than starts_local means the session ends after midnight.';
create index sessions_gym on public.sessions (gym_id) where status = 'published';
create index sessions_version on public.sessions (schedule_version_id);

create table public.session_exceptions (
  id               uuid primary key default gen_random_uuid(),
  session_id       uuid not null references public.sessions (id) on delete cascade,
  on_date          date not null,
  kind             text not null check (kind in ('cancelled', 'changed')),
  new_starts_local time,
  new_ends_local   time check (new_ends_local <> new_starts_local),
  reason           text check (char_length(reason) <= 200),
  created_at       timestamptz not null default now(),
  unique (session_id, on_date),
  constraint changed_dates_have_times check (kind <> 'changed' or (new_starts_local is not null and new_ends_local is not null))
);

-- Rules for a whole gym, or for one session. A session's own values win.
create table public.entry_rules (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid unique references public.gyms (venue_id) on delete cascade,
  session_id  uuid unique references public.sessions (id) on delete cascade,
  who         text not null default 'unknown' check (who in ('anyone', 'members', 'members_or_day_pass', 'residents', 'students', 'unknown')),
  price_cents int check (price_cents >= 0),
  price_note  text check (char_length(price_note) <= 200),
  age_min     int check (age_min between 0 and 99),
  age_max     int check (age_max between 0 and 99),
  how_to_join text not null default 'unknown' check (how_to_join in ('walk_in', 'sign_up', 'reservation', 'unknown')),
  join_url    text,
  created_at  timestamptz not null default now(),
  constraint one_owner check (num_nonnulls(gym_id, session_id) = 1)
);
comment on column public.entry_rules.price_cents is 'Null means not confirmed. 0 means confirmed free.';

-- ── Approving and rejecting ─────────────────────────────────────────────────

create function public.publish_schedule_version(p_version_id uuid, p_replaces uuid[] default '{}', p_confirm_empty boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  version public.schedule_versions;
  source  public.schedule_sources;
begin
  if not private.is_admin() then raise exception 'admin_only'; end if;

  select * into version from public.schedule_versions where id = p_version_id for update;
  if not found then raise exception 'version_not_found'; end if;
  if version.status <> 'draft' then raise exception 'not_a_draft'; end if;
  if version.starts_on is null then raise exception 'start_date_needed'; end if;

  select * into source from public.schedule_sources where id = version.source_id;
  if source.permission = 'refused' then raise exception 'gym_said_no'; end if;

  if not p_confirm_empty and not exists (
    select 1 from public.sessions where schedule_version_id = p_version_id and status = 'draft'
  ) then raise exception 'no_sessions'; end if;

  if exists (
    select 1 from unnest(p_replaces) as r (id)
    where not exists (select 1 from public.schedule_versions v where v.id = r.id and v.source_id = version.source_id and v.status = 'published')
  ) then raise exception 'cannot_replace'; end if;

  update public.sessions set status = 'removed' where schedule_version_id = any (p_replaces) and status = 'published';
  update public.schedule_versions set status = 'replaced' where id = any (p_replaces);

  update public.sessions
     set status = 'published', source_url = coalesce(source_url, source.page_url), last_verified_at = now()
   where schedule_version_id = p_version_id and status = 'draft';
  update public.schedule_versions
     set status = 'published', reviewed_by = auth.uid(), reviewed_at = clock_timestamp()
   where id = p_version_id;
end $$;

create function public.reject_schedule_version(p_version_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'admin_only'; end if;
  update public.schedule_versions
     set status = 'rejected', reject_reason = p_reason, reviewed_by = auth.uid(), reviewed_at = clock_timestamp()
   where id = p_version_id and status = 'draft';
  if not found then raise exception 'not_a_draft'; end if;
  update public.sessions set status = 'removed' where schedule_version_id = p_version_id;
end $$;

-- ── Access ──────────────────────────────────────────────────────────────────

alter table public.schedule_sources   enable row level security;
alter table public.schedule_versions  enable row level security;
alter table public.sessions           enable row level security;
alter table public.session_exceptions enable row level security;
alter table public.entry_rules        enable row level security;

-- Both functions check for an admin on their first line.
grant execute on function public.publish_schedule_version(uuid, uuid[], boolean) to authenticated;
grant execute on function public.reject_schedule_version(uuid, text) to authenticated;

grant select on public.sessions, public.session_exceptions, public.entry_rules to anon, authenticated;
create policy "anyone reads published sessions" on public.sessions for select to anon, authenticated
  using (status = 'published' and exists (select 1 from public.gyms g where g.venue_id = gym_id));
create policy "anyone reads changes to published sessions" on public.session_exceptions for select to anon, authenticated
  using (exists (select 1 from public.sessions s where s.id = session_id));
create policy "anyone reads entry rules" on public.entry_rules for select to anon, authenticated
  using (exists (select 1 from public.gyms g where g.venue_id = gym_id) or exists (select 1 from public.sessions s where s.id = session_id));

grant select on public.schedule_sources, public.schedule_versions to authenticated;

-- Admins edit places and schedules directly. Every change is logged.
do $$
declare t text;
begin
  foreach t in array array['sports', 'venues', 'courts', 'gyms', 'schedule_sources', 'schedule_versions', 'sessions', 'session_exceptions', 'entry_rules'] loop
    execute format('grant insert, update, delete on public.%I to authenticated', t);
    execute format('create policy "admins manage" on public.%I for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()))', t);
    execute format('create trigger log_change after insert or update or delete on public.%I for each row execute function private.log_change()', t);
  end loop;
end $$;
