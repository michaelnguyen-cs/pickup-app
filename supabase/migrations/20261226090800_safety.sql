-- Reporting, blocking and deleting an account.

create table public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index blocks_blocked on public.blocks (blocked_id);

create table public.reports (
  id          bigint generated always as identity primary key,
  reporter_id uuid references public.profiles (id) on delete set null,
  person_id   uuid references public.profiles (id) on delete set null,
  game_id     uuid references public.games (id) on delete set null,
  reason      text not null check (reason in ('unsafe', 'harassment', 'fake_game', 'no_show', 'bad_text', 'other')),
  note        text check (char_length(note) <= 500),
  status      text not null default 'open' check (status in ('open', 'dismissed', 'acted')),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at  timestamptz not null default now()
);
create index reports_open on public.reports (created_at) where status = 'open';
create index reports_person on public.reports (person_id);

create function private.blocked_pair(p_one uuid, p_two uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blocks where (blocker_id = p_one and blocked_id = p_two) or (blocker_id = p_two and blocked_id = p_one))
$$;

/* True when the caller and this person have a block between them, in either direction. */
create function private.is_blocked(p_person uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select private.blocked_pair(auth.uid(), p_person) $$;

/* Who the caller means: a player in a game they share, or the host when no player is named. */
create function private.person_in_game(p_game_id uuid, p_player_id uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare person uuid;
begin
  if p_player_id is null then
    select host_id into person from public.games where id = p_game_id;
  else
    select p.user_id into person from public.game_players p
    where p.game_id = p_game_id and p.user_id = p_player_id
      and exists (select 1 from public.game_players mine where mine.game_id = p_game_id and mine.user_id = auth.uid());
  end if;
  return person;
end $$;

create function private.block(p_person uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare shared record;
begin
  if p_person is null or p_person = auth.uid() then raise exception 'player_not_found'; end if;
  insert into public.blocks (blocker_id, blocked_id) values (auth.uid(), p_person) on conflict do nothing;
  -- Take each of them out of the other's upcoming games.
  for shared in
    select g.id, p.user_id from public.games g join public.game_players p on p.game_id = g.id and p.status <> 'out'
    where g.starts_at > now() and g.status <> 'cancelled'
      and ((g.host_id = auth.uid() and p.user_id = p_person) or (g.host_id = p_person and p.user_id = auth.uid()))
  loop perform private.drop_player(shared.id, shared.user_id); end loop;
end $$;

create function public.block_person(p_game_id uuid, p_player_id uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  perform private.block(private.person_in_game(p_game_id, p_player_id));
end $$;

create function public.my_blocks() returns table (person_id uuid, first_name text, blocked_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select b.blocked_id, p.first_name, b.created_at from public.blocks b join public.profiles p on p.id = b.blocked_id
  where b.blocker_id = auth.uid() order by b.created_at desc
$$;

create function public.unblock_person(p_person_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.blocks where blocker_id = auth.uid() and blocked_id = p_person_id
$$;

create function public.send_report(p_game_id uuid, p_reason text, p_note text default null, p_player_id uuid default null, p_block boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare person uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.games where id = p_game_id) then raise exception 'game_not_found'; end if;
  person := private.person_in_game(p_game_id, p_player_id);
  if p_player_id is not null and person is null then raise exception 'player_not_found'; end if;
  if (select count(*) from public.reports where reporter_id = auth.uid() and created_at > now() - interval '1 day') >= 10 then raise exception 'too_many_reports'; end if;
  insert into public.reports (reporter_id, person_id, game_id, reason, note) values (auth.uid(), person, p_game_id, p_reason, nullif(trim(p_note), ''));
  if p_block and person is not null then perform private.block(person); end if;
end $$;

/* Calls off what they host, frees their spots, then removes the account and everything personal. */
create function public.delete_account() returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_signed_in'; end if;
  perform private.end_run(id, 'The host left Pick-Up.', me) from public.runs where host_id = me and stopped_at is null;
  perform private.call_off(id, 'The host left Pick-Up.', me) from public.games where host_id = me and status <> 'cancelled' and starts_at > now();
  perform private.drop_player(p.game_id, me) from public.game_players p join public.games g on g.id = p.game_id
   where p.user_id = me and p.status <> 'out' and g.starts_at > now() and g.status <> 'cancelled';
  update public.games set note = null where host_id = me;
  update public.runs set note = null where host_id = me;
  update public.corrections set note = null where user_id = me;
  delete from auth.users where id = me;
end $$;

alter table public.blocks  enable row level security;
alter table public.reports enable row level security;

grant execute on function
  public.block_person(uuid, uuid), public.my_blocks(), public.unblock_person(uuid),
  public.send_report(uuid, text, text, uuid, boolean), public.delete_account()
  to authenticated;
