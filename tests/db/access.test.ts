import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startDatabase, TestDb } from './helpers';

let db: TestDb;
beforeAll(async () => { db = await startDatabase(); });
afterAll(async () => { await db?.close(); });
beforeEach(() => db.begin());
afterEach(() => db.rollback());

// Everything the app may call. Adding a function to the API means adding it here
// on purpose. This is what would have caught the prototype's admin hole.
const VISITOR_FUNCTIONS = ['upcoming_sessions'];
const PLAYER_FUNCTIONS = [
  ...VISITOR_FUNCTIONS, 'cancel_game', 'confirm_adult', 'game_roster', 'host_game', 'join_game', 'leave_game', 'my_games',
  'publish_schedule_version', 'reject_schedule_version', // both refuse anyone who is not an admin
];
const ADMIN_TABLES = [
  'sports', 'venues', 'courts', 'gyms', 'entry_rules', 'schedule_sources', 'schedule_versions', 'sessions', 'session_exceptions',
];

describe('the database as a whole', () => {
  it('has row level security on every table', async () => {
    const open = await db.sql(
      `select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity`,
    );
    expect(open).toEqual([]);
  });

  it.each([['anon', VISITOR_FUNCTIONS], ['authenticated', PLAYER_FUNCTIONS]])('lets %s call only the functions on the list', async (role, allowed) => {
    const rows = await db.sql(
      `select distinct proname from pg_proc where pronamespace = 'public'::regnamespace and has_function_privilege($1, oid, 'execute') order by 1`,
      [role],
    );
    expect(rows.map((r) => r.proname)).toEqual([...allowed].sort());
  });

  it('pins the search path of every function that bypasses access rules', async () => {
    const loose = await db.sql(
      `select proname from pg_proc where pronamespace in ('public'::regnamespace, 'private'::regnamespace) and prosecdef
         and not coalesce(array_to_string(proconfig, ',') like '%search_path=%', false)`,
    );
    expect(loose).toEqual([]);
  });
});

describe('a visitor', () => {
  it('sees active venues and published sessions, with their entry rules', async () => {
    const gym = await db.gym();
    await db.session(gym);
    await db.sql(`insert into public.entry_rules (gym_id, who, price_cents) values ($1, 'anyone', 500)`, [gym]);
    const visitor = db.as('anon');
    expect(await visitor.query(`select name from public.venues`)).toHaveLength(1);
    expect(await visitor.query(`select title from public.sessions`)).toHaveLength(1);
    expect(await visitor.query(`select price_cents from public.entry_rules`)).toEqual([{ price_cents: 500 }]);
  });

  it('does not see hidden venues or draft sessions', async () => {
    const hidden = await db.gym({ status: 'hidden' });
    await db.session(hidden, { status: 'draft' });
    expect(await db.as('anon').query(`select id from public.venues`)).toEqual([]);
    expect(await db.as('anon').query(`select id from public.sessions`)).toEqual([]);
  });

  it.each(['profiles', 'admins', 'change_log', 'schedule_sources', 'schedule_versions', 'game_players'])('cannot read %s', async (table) => {
    await expect(db.as('anon').query(`select * from public.${table}`)).rejects.toThrow(/permission denied/);
  });
});

describe('a normal player', () => {
  it.each(ADMIN_TABLES)('cannot add to, change or delete from %s', async (table) => {
    const gym = await db.gym();
    const session = await db.session(gym);
    await db.sql(`insert into public.courts (venue_id, sport, source) values ($1, 'basketball', 'manual')`, [gym]);
    await db.sql(`insert into public.entry_rules (gym_id) values ($1)`, [gym]);
    await db.sql(`insert into public.session_exceptions (session_id, on_date, kind) values ($1, '2027-02-01', 'cancelled')`, [session]);
    const [source] = await db.sql(`insert into public.schedule_sources (gym_id, page_url, kind) values ($1, 'https://x.example', 'pdf') returning id`, [gym]);
    await db.sql(`insert into public.schedule_versions (source_id) values ($1)`, [source.id]);
    const before = await db.sql(`select to_jsonb(t) as row from public.${table} t order by 1`);
    expect(before.length).toBeGreaterThan(0);

    const player = db.as('authenticated', await db.person());
    // Copying an existing row reaches the access rule before any other check can refuse it.
    const columns = Object.keys(before[0].row).filter((c) => c !== 'location').join(', '); // location is generated
    await expect(player.query(`insert into public.${table} (${columns}) select ${columns} from jsonb_populate_record(null::public.${table}, $1)`, [before[0].row]))
      .rejects.toThrow(/row-level security|permission denied/);
    const column = Object.keys(before[0].row)[0];
    await player.query(`update public.${table} set ${column} = ${column}`).catch(() => undefined);
    await player.query(`delete from public.${table}`).catch(() => undefined);
    expect(await db.sql(`select to_jsonb(t) as row from public.${table} t order by 1`)).toEqual(before);
  });

  it('is refused on every admin action', async () => {
    const player = db.as('authenticated', await db.person());
    const id = '00000000-0000-0000-0000-000000000000';
    await expect(player.query(`select public.publish_schedule_version($1)`, [id])).rejects.toThrow(/admin_only/);
    await expect(player.query(`select public.reject_schedule_version($1, 'no')`, [id])).rejects.toThrow(/admin_only/);
  });

  it('cannot become an admin', async () => {
    const id = await db.person();
    const player = db.as('authenticated', id);
    await expect(player.query(`insert into public.admins (user_id) values ($1)`, [id])).rejects.toThrow(/permission denied/);
    await expect(player.query(`select * from public.admins`)).rejects.toThrow(/permission denied/);
  });

  it('can edit their own name and sports, but not their age check or suspension', async () => {
    const id = await db.person({ adult: false });
    const player = db.as('authenticated', id);
    await player.query(`update public.profiles set first_name = 'Sam', sports = '{volleyball}' where id = $1`, [id]);
    expect(await player.query(`select first_name, sports from public.profiles`)).toEqual([{ first_name: 'Sam', sports: ['volleyball'] }]);
    await expect(player.query(`update public.profiles set adult_confirmed_at = now() where id = $1`, [id])).rejects.toThrow(/permission denied/);
    await expect(player.query(`update public.profiles set photo_url = 'https://tracker.example/x.png' where id = $1`, [id])).rejects.toThrow(/permission denied/);
    await expect(player.query(`update public.profiles set suspended_at = null where id = $1`, [id])).rejects.toThrow(/permission denied/);
  });

  it("cannot read or change anyone else's profile", async () => {
    const other = await db.person({ name: 'Private' });
    const player = db.as('authenticated', await db.person());
    expect(await player.query(`select * from public.profiles where id = $1`, [other])).toEqual([]);
    await player.query(`update public.profiles set first_name = 'Hacked' where id = $1`, [other]);
    expect(await db.sql(`select first_name from public.profiles where id = $1`, [other])).toEqual([{ first_name: 'Private' }]);
  });

  it('cannot write games or players directly, which would skip the hosting rules', async () => {
    const id = await db.person({ adult: false });
    const venue = await db.venue({ hosting_allowed: false });
    const player = db.as('authenticated', id);
    await expect(player.query(
      `insert into public.games (venue_id, host_id, sport, starts_at, ends_at) values ($1, $2, 'basketball', now() + interval '1 hour', now() + interval '2 hours')`,
      [venue, id],
    )).rejects.toThrow(/permission denied/);
    await expect(player.query(`insert into public.game_players (game_id, user_id) values (gen_random_uuid(), $1)`, [id])).rejects.toThrow(/permission denied/);
  });
});

describe('the schedule reader on the server', () => {
  it('can save what it read as a draft that nobody sees yet', async () => {
    const gym = await db.gym();
    const server = db.as('service_role');
    const [from] = await server.query(`insert into public.schedule_sources (gym_id, page_url, kind) values ($1, 'https://x.example', 'image') returning id`, [gym]);
    const [version] = await server.query(`insert into public.schedule_versions (source_id, starts_on, confidence) values ($1, '2027-01-04', 70) returning id`, [from.id]);
    await server.query(
      `insert into public.sessions (gym_id, schedule_version_id, title, weekday, starts_local, ends_local, starts_on)
       values ($1, $2, 'Open gym', 1, '19:00', '21:00', '2027-01-04')`, [gym, version.id]);
    expect(await db.as('anon').query(`select * from public.sessions`)).toEqual([]);
  });
});

describe('an admin', () => {
  it('can edit places and schedules, and every change is logged with who made it', async () => {
    const id = await db.person({ admin: true });
    const admin = db.as('authenticated', id);
    const [venue] = await admin.query(
      `insert into public.venues (name, town, latitude, longitude, source) values ('New Gym', 'Andover', 42.66, -71.14, 'manual') returning id`,
    );
    await admin.query(`insert into public.gyms (venue_id) values ($1)`, [venue.id]);
    await admin.query(`update public.venues set name = 'Better Gym' where id = $1`, [venue.id]);
    const log = await admin.query(`select table_name, action, changed_by, new_row ->> 'name' as name from public.change_log order by id`);
    expect(log).toEqual([
      { table_name: 'venues', action: 'INSERT', changed_by: id, name: 'New Gym' },
      { table_name: 'gyms', action: 'INSERT', changed_by: id, name: null },
      { table_name: 'venues', action: 'UPDATE', changed_by: id, name: 'Better Gym' },
    ]);
  });

  it('cannot edit the change log', async () => {
    const admin = db.as('authenticated', await db.person({ admin: true }));
    await expect(admin.query(`delete from public.change_log`)).rejects.toThrow(/permission denied/);
  });
});
