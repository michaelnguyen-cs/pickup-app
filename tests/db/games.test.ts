import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startDatabase, TestDb } from './helpers';

let db: TestDb;
beforeAll(async () => { db = await startDatabase(); });
afterAll(async () => { await db?.close(); });
beforeEach(() => db.begin());
afterEach(() => db.rollback());

type HostOptions = { startsIn?: string; lasts?: string; limit?: number; minimum?: number; weekly?: boolean; note?: string };
async function host(userId: string, venue: string, o: HostOptions = {}): Promise<string> {
  const [row] = await db.as('authenticated', userId).query(
    `select public.host_game(p_venue_id => $1, p_sport => 'basketball', p_starts_at => now() + $2::interval, p_ends_at => now() + $2::interval + $3::interval,
       p_player_limit => $4, p_minimum_players => $5, p_weekly => $6, p_note => $7) as id`,
    [venue, o.startsIn ?? '1 day', o.lasts ?? '2 hours', o.limit ?? 10, o.minimum ?? 2, o.weekly ?? false, o.note ?? null]);
  return row.id;
}
const call = (userId: string, fn: string, ...args: unknown[]) =>
  db.as('authenticated', userId).query(`select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as result`, args).then((r) => r[0].result);
const join = (userId: string, game: string) => call(userId, 'join_game', game);
const leave = (userId: string, game: string) => call(userId, 'leave_game', game);
const page = (userId: string | null, game: string) => db.as(userId ? 'authenticated' : 'anon', userId).query(`select public.game_page($1) as g`, [game]).then((r) => r[0].g);
const state = async (game: string) => (await db.sql(`select status, players_in, players_waiting, cancel_reason from public.games where id = $1`, [game]))[0];
const alerts = (userId: string) => db.sql(`select kind, body from public.alerts where user_id = $1 order by id`, [userId]);
/** Moves a game to start this long from now. */
const moveTo = (game: string, startsIn: string) =>
  db.sql(`update public.games set starts_at = now() + $2::interval, ends_at = now() + $2::interval + interval '2 hours' where id = $1`, [game, startsIn]);
const runChecks = () => db.sql(`select private.run_game_checks()`);
const people = (count: number) => Promise.all(Array.from({ length: count }, (_, i) => db.person({ name: `Player ${i + 1}` })));

describe('hosting a game', () => {
  it('adds the host as the first player', async () => {
    const id = await host(await db.person(), await db.venue());
    expect(await state(id)).toMatchObject({ status: 'planned', players_in: 1 });
  });

  it('needs a signed-in adult who is not suspended', async () => {
    const venue = await db.venue();
    await expect(db.as('authenticated').query(`select public.host_game($1, 'basketball', now() + interval '1 day', now() + interval '1 day 1 hour')`, [venue])).rejects.toThrow(/not_signed_in/);
    await expect(host(await db.person({ adult: false }), venue)).rejects.toThrow(/adult_confirmation_needed/);
    await expect(host(await db.person({ suspended: true }), venue)).rejects.toThrow(/account_suspended/);
  });

  it('works after the player confirms they are 18 or over', async () => {
    const id = await db.person({ adult: false });
    await db.as('authenticated', id).query(`select public.confirm_adult()`);
    expect(await host(id, await db.venue())).toBeTruthy();
  });

  it('is refused at venues that are hidden or do not allow it', async () => {
    const id = await db.person();
    await expect(host(id, await db.venue({ hosting_allowed: false }))).rejects.toThrow(/hosting_not_allowed/);
    await expect(host(id, await db.venue({ status: 'hidden' }))).rejects.toThrow(/venue_not_available/);
  });

  it('must start within the next 28 days and last between 30 minutes and 6 hours', async () => {
    const id = await db.person();
    const venue = await db.venue();
    await expect(host(id, venue, { startsIn: '-1 hour' })).rejects.toThrow(/start_in_past/);
    await expect(host(id, venue, { startsIn: '29 days' })).rejects.toThrow(/too_far_ahead/);
    await expect(host(id, venue, { lasts: '10 minutes' })).rejects.toThrow(/bad_times/);
    await expect(host(id, venue, { lasts: '7 hours' })).rejects.toThrow(/bad_times/);
    expect(await host(id, venue, { startsIn: '27 days' })).toBeTruthy();
  });

  it('stops one person from flooding the map, and refuses contact details in the note', async () => {
    const id = await db.person();
    const venue = await db.venue();
    await expect(host(id, venue, { note: 'Text 978 555 0100' })).rejects.toThrow(/no_contact_details/);
    for (let day = 1; day <= 5; day++) await host(id, venue, { startsIn: `${day} days` });
    await expect(host(id, venue)).rejects.toThrow(/too_many_games/);
  });
});

describe('a weekly run', () => {
  it('creates a separate game for each date, at the same local time across the clock change', async () => {
    const h = await db.person();
    const venue = await db.venue();
    // Tuesday 7 p.m. in Massachusetts. The clocks change on Sunday, March 14, 2027.
    const [run] = await db.sql(`insert into public.runs (venue_id, host_id, sport, level, weekday, starts_local, lasts, time_zone, starts_on, player_limit, minimum_players)
      values ($1, $2, 'basketball', 'any', extract(dow from now() at time zone 'America/New_York' + interval '1 day'), '19:00', '2 hours', 'America/New_York', current_date, 10, 4) returning id`, [venue, h]);
    await db.sql(`select private.add_run_dates($1)`, [run.id]);
    const dates = await db.sql(`select to_char(starts_at at time zone time_zone, 'HH24:MI') as at, players_in from public.games where run_id = $1`, [run.id]);
    expect(dates.length).toBeGreaterThanOrEqual(4);
    expect(dates.every((d) => d.at === '19:00' && d.players_in === 1)).toBe(true);
    await db.sql(`select private.extend_runs()`);
    expect(await db.sql(`select id from public.games where run_id = $1`, [run.id])).toHaveLength(dates.length);
  });

  it('joining one week leaves the next week empty', async () => {
    const [h, a] = await people(2);
    const first = await host(h, await db.venue(), { weekly: true });
    await join(a, first);
    const weeks = await db.sql(`select players_in from public.games where run_id = (select run_id from public.games where id = $1) order by starts_at`, [first]);
    expect(weeks.length).toBeGreaterThanOrEqual(4);
    expect(weeks.map((w) => w.players_in)).toEqual([2, ...weeks.slice(1).map(() => 1)]);
  });

  it('can skip one date, or stop for good and tell everyone who joined', async () => {
    const [h, a, stranger] = await people(3);
    const first = await host(h, await db.venue(), { weekly: true });
    const [{ run_id: run }] = await db.sql(`select run_id from public.games where id = $1`, [first]);
    await call(h, 'cancel_game', first, 'Away');
    expect((await db.sql(`select count(*)::int as n from public.games where run_id = $1 and status = 'planned'`, [run]))[0].n).toBeGreaterThanOrEqual(3);
    const [next] = await db.sql(`select id from public.games where run_id = $1 and status = 'planned' order by starts_at limit 1`, [run]);
    await join(a, next.id);
    await expect(call(stranger, 'stop_run', run)).rejects.toThrow(/not_your_game/);
    await call(h, 'stop_run', run);
    expect(await db.sql(`select id from public.games where run_id = $1 and status <> 'cancelled'`, [run])).toEqual([]);
    expect((await alerts(a)).map((x) => x.kind)).toEqual(['called_off']);
    await db.sql(`select private.extend_runs()`);
    expect(await db.sql(`select id from public.games where run_id = $1 and status <> 'cancelled'`, [run])).toEqual([]);
  });
});

describe('my games', () => {
  it("never shows another person's game as mine", async () => {
    const [ana, ben] = await people(2);
    const anas = await host(ana, await db.venue());
    const mine = (id: string) => db.as('authenticated', id).query(`select game_id, is_host, my_status from public.my_games()`);
    expect(await mine(ana)).toEqual([{ game_id: anas, is_host: true, my_status: 'in' }]);
    expect(await mine(ben)).toEqual([]);
    await join(ben, anas);
    expect(await mine(ben)).toEqual([{ game_id: anas, is_host: false, my_status: 'in' }]);
    await leave(ben, anas);
    expect(await mine(ben)).toEqual([]);
  });
});

describe('joining, leaving and the waitlist', () => {
  it('puts extra players on the waitlist, in order, and fills an open spot from it', async () => {
    const [h, a, b, c] = await people(4);
    const game = await host(h, await db.venue(), { limit: 2 });
    expect([await join(a, game), await join(b, game), await join(c, game)]).toEqual(['in', 'waiting', 'waiting']);
    expect(await state(game)).toMatchObject({ players_in: 2, players_waiting: 2 });
    expect((await page(c, game)).my_place).toBe(2);
    await leave(a, game);
    expect(await state(game)).toMatchObject({ players_in: 2, players_waiting: 1 });
    expect((await page(b, game)).my_status).toBe('in');
    expect((await alerts(b)).map((x) => x.kind)).toEqual(['spot_open']);
    expect(await alerts(c)).toEqual([]);
    expect(await join(a, game)).toBe('waiting');
    expect((await page(a, game)).my_place).toBe(2);
  });

  it('counts a player once, however often they tap join', async () => {
    const [h, a] = await people(2);
    const game = await host(h, await db.venue());
    await join(a, game);
    await join(a, game);
    expect(await state(game)).toMatchObject({ players_in: 2 });
  });

  it('needs an adult, and a game that is still on', async () => {
    const h = await db.person();
    const game = await host(h, await db.venue());
    await expect(join(await db.person({ adult: false }), game)).rejects.toThrow(/adult_confirmation_needed/);
    await call(h, 'cancel_game', game, 'Rain');
    await expect(join(await db.person(), game)).rejects.toThrow(/game_not_open/);
  });

  it('makes the host cancel instead of leaving, and only the host or an admin can cancel', async () => {
    const h = await db.person();
    const game = await host(h, await db.venue());
    await expect(leave(h, game)).rejects.toThrow(/host_cannot_leave/);
    await expect(call(await db.person(), 'cancel_game', game, 'Rain')).rejects.toThrow(/not_your_game/);
    await call(await db.person({ admin: true }), 'cancel_game', game, 'Rain');
    expect(await state(game)).toMatchObject({ status: 'cancelled', cancel_reason: 'Rain' });
  });
});

describe('game day', () => {
  it('asks everyone In or Out three hours before, once', async () => {
    const [h, a] = await people(2);
    const game = await host(h, await db.venue());
    await join(a, game);
    await runChecks();
    expect(await alerts(a)).toEqual([]);
    await moveTo(game, '2 hours 59 minutes');
    await runChecks();
    await runChecks();
    expect((await alerts(a)).map((x) => x.kind)).toEqual(['confirm']);
    expect((await alerts(h)).map((x) => x.kind)).toEqual(['confirm']);
  });

  it('is confirmed when the host says In, but not days ahead', async () => {
    const [h, a] = await people(2);
    const game = await host(h, await db.venue(), { startsIn: '3 days' });
    await expect(call(h, 'confirm_game', game)).rejects.toThrow(/too_early/);
    await moveTo(game, '2 hours 30 minutes');
    await join(a, game);
    await call(a, 'confirm_game', game);
    expect(await state(game)).toMatchObject({ status: 'planned' });
    await call(h, 'confirm_game', game);
    expect(await state(game)).toMatchObject({ status: 'confirmed' });
  });

  /** Asked an hour ago, and now two hours before the start. */
  async function twoHoursBefore(game: string) {
    await moveTo(game, '1 hour 59 minutes');
    await db.sql(`update public.games set asked_at = now() - interval '1 hour' where id = $1`, [game]);
    await runChecks();
  }

  it('is called off two hours before without enough players', async () => {
    const [h, a] = await people(2);
    const game = await host(h, await db.venue(), { minimum: 4 });
    await join(a, game);
    await twoHoursBefore(game);
    expect(await state(game)).toMatchObject({ status: 'cancelled', cancel_reason: 'Not enough players.' });
    expect((await alerts(a)).map((x) => x.kind)).toEqual(['called_off']);
    expect((await alerts(h)).map((x) => x.kind)).toEqual(['called_off']);
  });

  it('moves someone who did not answer behind the waitlist, but never the host', async () => {
    const [h, quiet, ready, waiter] = await people(4);
    const game = await host(h, await db.venue(), { limit: 3 });
    for (const p of [quiet, ready, waiter]) await join(p, game);
    await call(ready, 'confirm_game', game);
    await twoHoursBefore(game);
    const status = async (id: string) => (await page(id, game)).my_status;
    expect([await status(h), await status(quiet), await status(ready), await status(waiter)]).toEqual(['in', 'waiting', 'in', 'in']);
    expect(await state(game)).toMatchObject({ status: 'planned', players_in: 3 });
  });

  it('keeps a quiet player when nobody is waiting', async () => {
    const [h, quiet] = await people(2);
    const game = await host(h, await db.venue());
    await join(quiet, game);
    await twoHoursBefore(game);
    expect((await page(quiet, game)).my_status).toBe('in');
  });

  it('never calls a game off before people had time to answer', async () => {
    const h = await db.person();
    const game = await host(h, await db.venue(), { minimum: 4 });
    await moveTo(game, '1 hour 30 minutes'); // the timer was down until now
    await runChecks();
    expect(await state(game)).toMatchObject({ status: 'planned' });
  });

  it('skips the check for a game posted at the last minute', async () => {
    const game = await host(await db.person(), await db.venue(), { startsIn: '1 hour', minimum: 6 });
    await runChecks();
    expect(await state(game)).toMatchObject({ status: 'confirmed' });
  });
});

describe('the game page', () => {
  it('shows names and messages only to people in the game', async () => {
    const [h, a, outsider] = [await db.person({ name: 'Hana' }), await db.person({ name: 'Ari' }), await db.person()];
    const game = await host(h, await db.venue());
    await join(a, game);
    await call(h, 'post_update', game, 'running_late');
    const inside = await page(a, game);
    expect(inside.players.map((p: any) => [p.first_name, p.is_host, p.is_me])).toEqual([['Hana', true, false], ['Ari', false, true]]);
    expect(inside.updates).toMatchObject([{ kind: 'running_late', first_name: 'Hana' }]);
    expect(await page(outsider, game)).toMatchObject({ players: null, updates: null, host_name: 'Hana', players_in: 2, is_host: false });
    const visitor = await page(null, game);
    expect(visitor).toMatchObject({ players: null, host_name: null, players_in: 2, is_host: false });
    expect(JSON.stringify(visitor)).not.toContain(h);
    await leave(a, game);
    expect((await page(a, game)).players).toBeNull();
  });

  it('lets only people in the game post one of the set messages', async () => {
    const [h, a, outsider] = await people(3);
    const game = await host(h, await db.venue());
    await join(a, game);
    await expect(call(outsider, 'post_update', game, 'on_my_way')).rejects.toThrow(/not_in_game/);
    await expect(call(a, 'post_update', game, 'call me at home')).rejects.toThrow(/check constraint/);
    await call(h, 'post_update', game, 'court_busy');
    await call(a, 'post_update', game, 'on_my_way');
    expect((await alerts(a)).map((x) => x.body)).toEqual(['The court is busy right now.']);
    expect(await alerts(h)).toEqual([]);
  });
});
