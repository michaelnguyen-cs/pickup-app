import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startDatabase, TestDb } from './helpers';

let db: TestDb;
beforeAll(async () => { db = await startDatabase(); });
afterAll(async () => { await db?.close(); });
beforeEach(() => db.begin());
afterEach(() => db.rollback());

const call = (userId: string, fn: string, args: Record<string, unknown> = {}) => {
  const names = Object.keys(args);
  return db.as('authenticated', userId).query(`select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as result`, Object.values(args)).then((r) => r[0]?.result);
};
const host = (userId: string, venue: string, start = '1 day', extra: Record<string, unknown> = {}) => db.sql(`select now() + $1::interval as s, now() + $1::interval + interval '2 hours' as e`, [start])
  .then(([t]) => call(userId, 'host_game', { p_venue_id: venue, p_sport: 'basketball', p_starts_at: t.s, p_ends_at: t.e, ...extra }));
const feed = (userId: string | null = null, days = 2) => db.as(userId ? 'authenticated' : 'anon', userId).query(
  `select kind, id, state, title, people_here, reported_closed, call_ahead, total::int from public.whats_on(now(), now() + make_interval(days => $1))`, [days]);
/** A session at this gym that is on right now. */
const sessionNow = (gym: string) => db.sql(`select extract(dow from now() at time zone 'America/New_York')::int as d, (now() at time zone 'America/New_York')::date as today`).then(([n]) =>
  db.session(gym, { weekday: n.d, starts_local: '00:00', ends_local: '23:59:59', starts_on: '2026-01-01' }).then((id) => ({ id, today: n.today })));
const AT = { p_latitude: 42.66, p_longitude: -71.14 };

describe('checking in', () => {
  it('turns a game live once two people are there, and expires after 90 minutes', async () => {
    const [h, a] = [await db.person(), await db.person()];
    const venue = await db.venue();
    const game = await host(h, venue, '10 minutes');
    const checkIn = (id: string) => call(id, 'check_in', { p_venue_id: venue, p_sport: 'basketball', ...AT });
    expect(await checkIn(h)).toBe(1);
    expect(await checkIn(h)).toBe(1); // the same person twice is still one
    expect(await feed()).toMatchObject([{ id: game, state: 'confirmed' }]);
    expect(await checkIn(a)).toBe(2);
    expect(await feed()).toMatchObject([{ id: game, state: 'live', people_here: 2 }]);
    await db.sql(`update public.check_ins set expires_at = now() where user_id = $1`, [a]);
    expect(await feed()).toMatchObject([{ state: 'confirmed' }]);
  });

  it('needs the phone to be within 150 meters, and stores no location', async () => {
    const venue = await db.venue();
    const id = await db.person();
    const near = { p_latitude: 42.661, p_longitude: -71.14 }; // about 111 m north
    const far = { p_latitude: 42.662, p_longitude: -71.14 }; // about 222 m north
    await expect(call(id, 'check_in', { p_venue_id: venue, p_sport: 'basketball', ...far })).rejects.toThrow(/too_far/);
    await call(id, 'check_in', { p_venue_id: venue, p_sport: 'basketball', ...near });
    const [row] = await db.sql(`select * from public.check_ins`);
    expect(Object.keys(row).filter((k) => /lat|lon|loc|point/.test(k))).toEqual([]);
  });

  it('shows an unscheduled court when people are playing there', async () => {
    const venue = await db.venue();
    for (let i = 0; i < 2; i++) await call(await db.person(), 'check_in', { p_venue_id: venue, p_sport: 'basketball', ...AT });
    expect(await feed()).toMatchObject([{ kind: 'court', state: 'live', people_here: 2 }]);
  });

  it('does not count someone who says nobody is there', async () => {
    const venue = await db.venue();
    await call(await db.person(), 'check_in', { p_venue_id: venue, p_sport: 'basketball', ...AT });
    expect(await call(await db.person(), 'check_in', { p_venue_id: venue, p_sport: 'basketball', ...AT, p_is_here: false })).toBe(1);
  });
});

describe('corrections', () => {
  it('marks a session closed after two different people say so, for that date only', async () => {
    const gym = await db.gym();
    const { id: session, today } = await sessionNow(gym);
    const [a, b] = [await db.person(), await db.person()];
    const closed = (id: string) => call(id, 'send_correction', { p_venue_id: gym, p_kind: 'closed', p_session_id: session, p_on_date: today });
    await closed(a);
    await closed(a);
    expect((await feed())[0].reported_closed).toBe(false);
    await closed(b);
    expect((await feed(null, 8)).map((r) => r.reported_closed)).toEqual([true, false]);
  });

  it('must be about a session at that gym', async () => {
    const { id: session } = await sessionNow(await db.gym());
    await expect(call(await db.person(), 'send_correction', { p_venue_id: await db.gym(), p_kind: 'closed', p_session_id: session })).rejects.toThrow(/session_not_found/);
  });
});

describe('the Today list', () => {
  it('holds sessions and games together, with the full count', async () => {
    const gym = await db.gym();
    await sessionNow(gym);
    await host(await db.person(), await db.venue(), '20 hours');
    const rows = await feed(null, 1);
    expect(rows.map((r) => r.kind).sort()).toEqual(['game', 'session']);
    expect(rows[0].total).toBe(2);
  });

  it('says to call ahead in a holiday week, unless the gym posted a schedule for it', async () => {
    const gym = await db.gym();
    const monday = async (extra = {}) => db.session(gym, { weekday: 1, starts_on: '2027-01-01', ...extra });
    await monday();
    const on = async () => (await db.sql(`select on_date::text, call_ahead from public.upcoming_sessions('2027-02-08T05:00Z', '2027-02-23T05:00Z')`)).map((r) => r.call_ahead);
    await db.sql(`update public.sessions set last_verified_at = now()`);
    expect(await on()).toEqual([null, 'February vacation week', null]);
    const [source] = await db.sql(`insert into public.schedule_sources (gym_id, page_url, kind) values ($1, 'https://x.example', 'pdf') returning id`, [gym]);
    const [special] = await db.sql(`insert into public.schedule_versions (source_id, starts_on, ends_on, status, reviewed_at) values ($1, '2027-02-15', '2027-02-19', 'published', now()) returning id`, [source.id]);
    await db.sql(`delete from public.sessions`);
    await monday({ schedule_version_id: special.id });
    expect(await on()).toEqual([null]);
  });

  it('finds places by name or town, nearest first, and treats % as a plain character', async () => {
    await db.venue({ name: 'Far Park', latitude: 42.9 });
    await db.venue({ name: 'Near Park', latitude: 42.67 });
    const find = (q: string) => db.as('anon').query(`select name from public.find_places($1, null, 42.66, -71.14)`, [q]).then((r) => r.map((x) => x.name));
    expect(await find('andover')).toEqual(['Near Park', 'Far Park']);
    expect(await find('far')).toEqual(['Far Park']);
    expect(await find('%')).toEqual([]);
    expect(await db.as('anon').query(`select town, places::int from public.find_towns('and')`)).toEqual([{ town: 'Andover', places: 2 }]);
  });
});

describe('alerts', () => {
  it('tells venue followers about a new game, at most twice a day, and stays quiet at night', async () => {
    const [h, fan] = [await db.person(), await db.person()];
    const venue = await db.venue();
    await call(fan, 'follow', { p_venue_id: venue });
    for (const day of ['1 day', '2 days', '3 days']) await host(h, venue, day);
    const sent = await db.sql(`select push_after, extract(hour from push_after at time zone 'America/New_York')::int as hour from public.alerts where user_id = $1 order by id`, [fan]);
    expect(sent).toHaveLength(3);
    expect(sent.map((s) => s.push_after === null)).toEqual([false, false, true]);
    expect(sent.slice(0, 2).every((s) => s.hour >= 8 && s.hour < 22)).toBe(true);
    await call(fan, 'follow', { p_venue_id: venue, p_on: false });
    await host(h, venue, '4 days');
    expect(await db.sql(`select id from public.alerts where user_id = $1`, [fan])).toHaveLength(3);
  });

  it('sends one message for a weekly run, not one per week', async () => {
    const fan = await db.person();
    const venue = await db.venue();
    await call(fan, 'follow', { p_venue_id: venue });
    await host(await db.person(), venue, '2 days', { p_weekly: true });
    expect(await db.sql(`select id from public.alerts where user_id = $1`, [fan])).toHaveLength(1);
  });

  it('tells regulars how many spots are left a day ahead, once', async () => {
    const [h, regular] = [await db.person(), await db.person()];
    const game = await host(h, await db.venue(), '25 hours', { p_weekly: true, p_player_limit: 10 });
    const [{ run_id }] = await db.sql(`select run_id from public.games where id = $1`, [game]);
    await call(regular, 'follow', { p_run_id: run_id });
    for (let i = 0; i < 2; i++) await db.sql(`select private.tell_run_followers()`);
    expect(await db.sql(`select body from public.alerts where user_id = $1`, [regular])).toEqual([{ body: '1 in, 9 spots left.' }]);
  });

  it('hands each push to the sender once, and only the server can take them', async () => {
    const [h, a] = [await db.person(), await db.person()];
    await call(a, 'save_push_token', { p_token: 'ExponentPushToken[abc]' });
    const game = await host(h, await db.venue());
    await call(a, 'join_game', { p_game_id: game });
    await call(h, 'cancel_game', { p_game_id: game, p_reason: 'Rain' });
    await expect(call(a, 'take_alerts')).rejects.toThrow(/permission denied/);
    const take = () => db.as('service_role').query(`select token, title, game_id from public.take_alerts()`);
    expect(await take()).toEqual([{ token: 'ExponentPushToken[abc]', title: 'Game called off', game_id: game }]);
    expect(await take()).toEqual([]);
  });

  it('follows the phone to whoever signed in last', async () => {
    const [a, b] = [await db.person(), await db.person()];
    for (const id of [a, b]) await call(id, 'save_push_token', { p_token: 'ExponentPushToken[abc]' });
    expect(await db.sql(`select user_id from public.push_tokens`)).toEqual([{ user_id: b }]);
  });
});

describe('blocking and reporting', () => {
  it("hides each person's games from the other and takes them out of shared ones", async () => {
    const [h, a] = [await db.person(), await db.person({ name: 'Ari' })];
    const venue = await db.venue();
    const [hers, his] = [await host(h, venue), await host(a, venue, '2 days')];
    await call(a, 'join_game', { p_game_id: hers });
    await call(h, 'block_person', { p_game_id: hers, p_player_id: a });
    expect((await feed(a, 5)).map((r) => r.id)).toEqual([his]);
    expect((await feed(h, 5)).map((r) => r.id)).toEqual([hers]);
    expect(await call(a, 'game_page', { p_game_id: hers })).toBeNull();
    await expect(call(a, 'join_game', { p_game_id: hers })).rejects.toThrow(/game_not_found/);
    expect(await db.sql(`select players_in from public.games where id = $1`, [hers])).toEqual([{ players_in: 1 }]);
    const [blocked] = await db.as('authenticated', h).query(`select person_id, first_name from public.my_blocks()`);
    expect(blocked.first_name).toBe('Ari');
    await call(h, 'unblock_person', { p_person_id: blocked.person_id });
    expect(await feed(a, 5)).toHaveLength(2);
  });

  it('cannot name a player from a game you are not in', async () => {
    const [h, a, nosy] = [await db.person(), await db.person(), await db.person()];
    const game = await host(h, await db.venue());
    await call(a, 'join_game', { p_game_id: game });
    await expect(call(nosy, 'block_person', { p_game_id: game, p_player_id: a })).rejects.toThrow(/player_not_found/);
    await expect(call(nosy, 'send_report', { p_game_id: game, p_reason: 'other', p_player_id: a })).rejects.toThrow(/player_not_found/);
  });

  it('puts a report in front of the admin, who can suspend the person and clear their games', async () => {
    const [h, a, admin] = [await db.person({ name: 'Hana' }), await db.person(), await db.person({ admin: true })];
    const game = await host(h, await db.venue());
    await call(a, 'send_report', { p_game_id: game, p_reason: 'unsafe', p_note: 'Threw a punch', p_block: true });
    expect(await call(a, 'game_page', { p_game_id: game })).toBeNull();
    const { reports } = await call(admin, 'admin_home');
    expect(reports).toMatchObject([{ reason: 'unsafe', note: 'Threw a punch', person: 'Hana', earlier_reports: 0 }]);
    await call(admin, 'admin_close_report', { p_id: reports[0].id, p_suspend: true });
    expect(await db.sql(`select status from public.games where id = $1`, [game])).toEqual([{ status: 'cancelled' }]);
    await expect(host(h, await db.venue())).rejects.toThrow(/account_suspended/);
    expect((await call(admin, 'admin_home')).reports).toEqual([]);
  });
});

describe('deleting an account', () => {
  it('still accepts a report about a host who has left', async () => {
    const [h, a] = [await db.person(), await db.person()];
    const game = await host(h, await db.venue());
    await call(h, 'delete_account');
    await call(a, 'send_report', { p_game_id: game, p_reason: 'unsafe', p_block: true });
    expect(await db.sql(`select reason, person_id from public.reports`)).toEqual([{ reason: 'unsafe', person_id: null }]);
  });

  it('calls off hosted games, frees spots and removes everything personal', async () => {
    const [leaver, other, waiter] = [await db.person({ name: 'Leaver' }), await db.person(), await db.person()];
    const venue = await db.venue();
    const mine = await host(leaver, venue, '1 day', { p_note: 'Ask for Leaver' });
    await call(other, 'join_game', { p_game_id: mine });
    const theirs = await host(other, venue, '2 days', { p_player_limit: 2 });
    await call(leaver, 'join_game', { p_game_id: theirs });
    await call(waiter, 'join_game', { p_game_id: theirs });
    await call(leaver, 'delete_account');
    expect(await db.sql(`select status, host_id, note from public.games where id = $1`, [mine])).toEqual([{ status: 'cancelled', host_id: null, note: null }]);
    expect(await db.sql(`select body from public.alerts where user_id = $1`, [other])).toHaveLength(1);
    expect((await call(waiter, 'game_page', { p_game_id: theirs })).my_status).toBe('in');
    expect(await db.sql(`select id from public.profiles where id = $1 union select id from auth.users where id = $1`, [leaver])).toEqual([]);
    expect(await db.sql(`select user_id from public.game_players where user_id = $1`, [leaver])).toEqual([]);
  });
});

describe('the admin page', () => {
  it('adds a gym, drafts a schedule nobody sees, then publishes it', async () => {
    const admin = await db.person({ admin: true });
    const venue = await call(admin, 'admin_save_venue', { p_venue: { name: 'Town Y', kind: 'gym', town: 'Andover', latitude: 42.65, longitude: -71.15, is_indoor: true,
      gym: { phone: '978-555-0100', website: 'https://y.example' }, rules: { who: 'members_or_day_pass', price_cents: 1500, how_to_join: 'walk_in' }, courts: [{ sport: 'basketball', court_count: 2 }] } });
    const [now] = await db.sql(`select extract(dow from now() at time zone 'America/New_York')::int as d, ((now() at time zone 'America/New_York')::date - 1)::text as from_day`);
    const save = (sessions: unknown[], version: string | null = null) => call(admin, 'admin_save_draft', {
      p_gym_id: venue, p_page_url: 'https://y.example/gym', p_starts_on: now.from_day, p_ends_on: null, p_sessions: JSON.stringify(sessions), p_version_id: version });
    const row = { sport: 'basketball', title: 'Open gym', space: '', weekday: now.d, starts_local: '00:00', ends_local: '23:59:59' };
    const draft = await save([row]);
    expect(await save([row, { ...row, sport: '', title: 'Family gym' }], draft)).toBe(draft);
    expect(await feed(null, 1)).toEqual([]);
    expect((await call(admin, 'admin_home')).drafts).toMatchObject([{ id: draft, gym: 'Town Y', sessions: 2 }]);
    await call(admin, 'publish_schedule_version', { p_version_id: draft });
    expect((await feed(null, 1)).map((r) => r.title)).toEqual(['Family gym', 'Open gym']);
    const page = (await db.as('anon').query(`select public.venue_page($1) as p`, [venue]))[0].p;
    expect(page).toMatchObject({ name: 'Town Y', rules: { who: 'members_or_day_pass', price_cents: 1500 }, courts: [{ sport: 'basketball', court_count: 2 }] });
    expect(page.week[0].price_cents).toBe(1500);
    await expect(save([row], draft)).rejects.toThrow(/not_a_draft/);
  });

  it('cancels one date and puts it back', async () => {
    const admin = await db.person({ admin: true });
    const { id: session, today } = await sessionNow(await db.gym());
    await call(admin, 'admin_change_date', { p_session_id: session, p_on_date: today, p_kind: 'cancelled', p_reason: 'Floor repair' });
    expect(await feed(null, 1)).toHaveLength(0);
    await call(admin, 'admin_change_date', { p_session_id: session, p_on_date: today, p_kind: 'normal' });
    expect(await feed(null, 1)).toHaveLength(1);
  });

  it('leaves OpenStreetMap courts alone when a venue is edited', async () => {
    const admin = await db.person({ admin: true });
    const venue = await db.venue();
    await db.sql(`insert into public.courts (venue_id, sport, source, source_id, court_count) values ($1, 'basketball', 'osm', 'way/1', 1)`, [venue]);
    await call(admin, 'admin_save_venue', { p_venue: { id: venue, name: 'Renamed', kind: 'park', town: 'Andover', latitude: 42.66, longitude: -71.14, courts: [{ sport: 'basketball', court_count: 9 }, { sport: 'volleyball' }] } });
    expect(await db.sql(`select sport, source, court_count from public.courts order by sport`)).toEqual([
      { sport: 'basketball', source: 'osm', court_count: 1 }, { sport: 'volleyball', source: 'manual', court_count: null }]);
  });
});

describe('loading courts from OpenStreetMap', () => {
  const place = { source_id: 'way/9', name: 'Mill Park', kind: 'park', town: 'Andover', state: 'MA', latitude: 42.655, longitude: -71.145, is_indoor: null, hosting_allowed: true, courts: [{ sport: 'basketball', court_count: 2, surface: null, has_lights: null }] };
  const load = (places: unknown[]) => db.as('service_role').query(`select * from public.import_courts($1)`, [JSON.stringify(places)]).then((r) => r[0]);

  it('adds nothing the second time, and keeps what an admin changed', async () => {
    expect(await load([place])).toMatchObject({ added: 1, already_here: 0, courts_added: 1 });
    await db.sql(`update public.venues set name = 'Better Name', status = 'hidden'`);
    expect(await load([{ ...place, courts: [...place.courts, { sport: 'pickleball', court_count: 1 }] }])).toMatchObject({ added: 0, already_here: 1, courts_added: 1 });
    expect(await db.sql(`select name, status from public.venues`)).toEqual([{ name: 'Better Name', status: 'hidden' }]);
  });
  it('skips a spot where we already entered a place by hand', async () => {
    await db.venue({ name: 'Ours', latitude: 42.6551, longitude: -71.145 });
    expect(await load([place])).toMatchObject({ added: 0, too_close: [{ osm: 'Mill Park', ours: 'Ours' }] });
  });
  it('is closed to everyone but the server', async () => {
    await expect(db.as('authenticated', await db.person({ admin: true })).query(`select public.import_courts('[]')`)).rejects.toThrow(/permission denied/);
  });
});
