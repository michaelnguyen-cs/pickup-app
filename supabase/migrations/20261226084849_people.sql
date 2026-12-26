-- People, admins and the change log.
-- Nothing is open to the app by default. Each table and function below is
-- opened on purpose.

-- Extensions come first, so the locked-down defaults below do not close the map
-- functions that tables and checks need.
create schema if not exists extensions;
create extension if not exists postgis with schema extensions;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
alter default privileges revoke execute on functions from public;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

-- ── Sports ──────────────────────────────────────────────────────────────────
-- Adding a sport is one new row.

create table public.sports (
  id         text primary key check (id ~ '^[a-z_]+$'),
  name       text not null,
  sort_order int  not null
);
insert into public.sports (id, name, sort_order) values
  ('basketball', 'Basketball', 1), ('volleyball', 'Volleyball', 2), ('pickleball', 'Pickleball', 3);

-- ── Profiles ────────────────────────────────────────────────────────────────

create table public.profiles (
  id                 uuid primary key references auth.users (id) on delete cascade,
  first_name         text check (char_length(first_name) between 1 and 40),
  photo_url          text,
  home_town          text check (char_length(home_town) <= 80),
  sports             text[] not null default '{}',
  adult_confirmed_at timestamptz,
  suspended_at       timestamptz,
  created_at         timestamptz not null default now()
);
comment on column public.profiles.adult_confirmed_at is 'Set only by confirm_adult(), when the person says they are 18 or over.';

create function private.add_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end $$;

create trigger add_profile_after_signup after insert on auth.users
  for each row execute function private.add_profile();

create function public.confirm_adult() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  update public.profiles set adult_confirmed_at = coalesce(adult_confirmed_at, now()) where id = auth.uid();
end $$;

-- ── Admins ──────────────────────────────────────────────────────────────────
-- No access rules and no grants, so the app can never read or change this list.
-- Add an admin from the Supabase dashboard.

create table public.admins (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where user_id = auth.uid())
$$;

/* Returns the caller if they may host or join games, otherwise raises why not. */
create function private.require_player() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare me public.profiles;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into me from public.profiles where id = auth.uid();
  if me.suspended_at is not null then raise exception 'account_suspended'; end if;
  if me.adult_confirmed_at is null then raise exception 'adult_confirmation_needed'; end if;
  return me.id;
end $$;

-- ── Change log ──────────────────────────────────────────────────────────────

create table public.change_log (
  id         bigint generated always as identity primary key,
  table_name text not null,
  row_id     text not null,
  action     text not null,
  changed_by uuid,
  old_row    jsonb,
  new_row    jsonb,
  changed_at timestamptz not null default now()
);
create index change_log_row on public.change_log (table_name, row_id);

create function private.log_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  before_row jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) - 'extracted_text' - 'extracted_rows' end;
  after_row  jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) - 'extracted_text' - 'extracted_rows' end;
  any_row    jsonb := coalesce(after_row, before_row);
begin
  insert into public.change_log (table_name, row_id, action, changed_by, old_row, new_row)
  values (tg_table_name, coalesce(any_row ->> 'id', any_row ->> 'venue_id'), tg_op, auth.uid(), before_row, after_row);
  return null;
end $$;

-- ── Access ──────────────────────────────────────────────────────────────────

alter table public.sports     enable row level security;
alter table public.profiles   enable row level security;
alter table public.admins     enable row level security;
alter table public.change_log enable row level security;

grant execute on function private.is_admin() to authenticated;
grant execute on function public.confirm_adult() to authenticated;

grant select on public.sports to anon, authenticated;
create policy "anyone reads sports" on public.sports for select to anon, authenticated using (true);

grant select on public.profiles to authenticated;
-- photo_url stays closed until photos are uploaded to our own storage. An open
-- link here would let one player track everyone who sees their picture.
grant update (first_name, home_town, sports) on public.profiles to authenticated;
create policy "people read their own profile" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));
create policy "people edit their own profile" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

grant select on public.change_log to authenticated;
create policy "admins read the change log" on public.change_log for select to authenticated
  using ((select private.is_admin()));
