import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startDatabase, TestDb } from './helpers';

let db: TestDb;
beforeAll(async () => { db = await startDatabase(); });
afterAll(async () => { await db?.close(); });
beforeEach(() => db.begin());
afterEach(() => db.rollback());

const HOST = `select public.host_game(p_venue_id => $1, p_sport => 'basketball',
  p_starts_at => now() + $2::interval, p_ends_at => now() + $2::interval + $3::interval, p_player_limit => $4, p_minimum_players => 2) as id`;

async function host(userId: string, venue: string, options: { startsIn?: string; lasts?: string; limit?: number } = {}): Promise<string> {
  const [row] = await db.as('authenticated', userId).query(HOST, [venue, options.startsIn ?? '1 day', options.lasts ?? '2 hours', options.limit ?? 10]);
  return row.id;
}
const join = (userId: string, game: string) => db.as('authenticated', userId).query(`select public.join_game($1)`, [game]);
const leave = (userId: string, game: string) => db.as('authenticated', userId).query(`select public.leave_game($1)`, [game]);

describe('hosting a game', () => {
  it('adds the host as the first player', async () => {
    const id = await host(await db.person(), await db.venue());
    expect(await db.sql(`select status, players_in from public.games where id = $1`, [id])).toEqual([{ status: 'planned', players_in: 1 }]);
  });

  it('needs a signed-in adult who is not suspended', async () => {
    const venue = await db.venue();
    await expect(db.as('authenticated').query(HOST, [venue, '1 day', '2 hours', 10])).rejects.toThrow(/not_signed_in/);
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
});

describe('my games', () => {
  it("never shows another person's game as mine", async () => {
    const [ana, ben] = [await db.person(), await db.person()];
    const venue = await db.venue();
    const anas = await host(ana, venue);
    const mine = (id: string) => db.as('authenticated', id).query(`select game_id, is_host from public.my_games()`);
    expect(await mine(ana)).toEqual([{ game_id: anas, is_host: true }]);
    expect(await mine(ben)).toEqual([]);
    await join(ben, anas);
    expect(await mine(ben)).toEqual([{ game_id: anas, is_host: false }]);
  });

  it('does not reveal the host account to the public', async () => {
    await host(await db.person(), await db.venue());
    expect(await db.as('anon').query(`select sport, players_in from public.games`)).toEqual([{ sport: 'basketball', players_in: 1 }]);
    await expect(db.as('anon').query(`select host_id from public.games`)).rejects.toThrow(/permission denied/);
  });
});

describe('joining and leaving', () => {
  it('stops at the player limit, and a leaver frees the spot', async () => {
    const [h, a, b] = [await db.person(), await db.person(), await db.person()];
    const game = await host(h, await db.venue(), { limit: 2 });
    await join(a, game);
    await expect(join(b, game)).rejects.toThrow(/game_full/);
    await leave(a, game);
    await join(b, game);
    expect(await db.sql(`select players_in from public.games where id = $1`, [game])).toEqual([{ players_in: 2 }]);
  });

  it('counts a player once, however often they tap join', async () => {
    const [h, a] = [await db.person(), await db.person()];
    const game = await host(h, await db.venue());
    await join(a, game);
    await join(a, game);
    expect(await db.sql(`select players_in from public.games where id = $1`, [game])).toEqual([{ players_in: 2 }]);
  });

  it('needs an adult, and a game that is still on', async () => {
    const h = await db.person();
    const game = await host(h, await db.venue());
    await expect(join(await db.person({ adult: false }), game)).rejects.toThrow(/adult_confirmation_needed/);
    await db.as('authenticated', h).query(`select public.cancel_game($1, 'Rain')`, [game]);
    await expect(join(await db.person(), game)).rejects.toThrow(/game_not_open/);
  });

  it('makes the host cancel instead of leaving', async () => {
    const h = await db.person();
    const game = await host(h, await db.venue());
    await expect(leave(h, game)).rejects.toThrow(/host_cannot_leave/);
  });

  it('lets only the host or an admin cancel', async () => {
    const h = await db.person();
    const game = await host(h, await db.venue());
    const cancel = (id: string) => db.as('authenticated', id).query(`select public.cancel_game($1, 'Rain')`, [game]);
    await expect(cancel(await db.person())).rejects.toThrow(/not_your_game/);
    await cancel(await db.person({ admin: true }));
    expect(await db.sql(`select status, cancel_reason from public.games where id = $1`, [game])).toEqual([{ status: 'cancelled', cancel_reason: 'Rain' }]);
  });
});

describe('the player list', () => {
  it('shows first names only to people in the game', async () => {
    const [h, a, outsider] = [await db.person({ name: 'Hana' }), await db.person({ name: 'Ari' }), await db.person()];
    const game = await host(h, await db.venue());
    await join(a, game);
    const roster = (id: string) => db.as('authenticated', id).query(`select first_name, is_host from public.game_roster($1)`, [game]);
    expect(await roster(a)).toEqual([{ first_name: 'Hana', is_host: true }, { first_name: 'Ari', is_host: false }]);
    expect(await roster(outsider)).toEqual([]);
    await leave(a, game);
    expect(await roster(a)).toEqual([]);
  });
});
