// Made-up places, people and games for trying the app. Never load this into a real database.
import type { TestDb } from '../db/helpers';

export async function seedDemo(db: TestDb, idFor: (email: string) => string) {
  const person = async (email: string, name: string) => {
    const id = idFor(email);
    await db.sql(`insert into auth.users (id, email) values ($1, $2)`, [id, email]);
    await db.sql(`update public.profiles set first_name = $2, adult_confirmed_at = now(), sports = '{basketball,volleyball,pickleball}' where id = $1`, [id, name]);
    return id;
  };
  const people: string[] = [];
  for (const name of ['Dana', 'Luis', 'Priya', 'Marcus', 'Jo', 'Tess', 'Omar', 'Nina', 'Eli', 'Ruth', 'Sam', 'Kai']) people.push(await person(`${name.toLowerCase()}@demo.test`, name));
  await db.sql(`insert into public.admins (user_id) values ($1)`, [await person('admin@demo.test', 'Admin')]);

  const venue = async (name: string, town: string, kind: string, latitude: number, longitude: number, indoor: boolean | null, courts: [string, number][], hosting = true) => {
    const [v] = await db.sql(`insert into public.venues (name, town, kind, latitude, longitude, is_indoor, hosting_allowed, source, last_verified_at, address)
      values ($1, $2, $3, $4, $5, $6, $7, 'manual', now() - interval '4 days', $8) returning id`, [name, town, kind, latitude, longitude, indoor, hosting, `${name}, ${town}`]);
    for (const [sport, count] of courts) await db.sql(`insert into public.courts (venue_id, sport, court_count, source) values ($1, $2, $3, 'manual')`, [v.id, sport, count]);
    return v.id as string;
  };
  const north = await venue('Demo North Gym', 'Andover', 'gym', 42.668, -71.146, true, [['basketball', 2], ['volleyball', 2], ['pickleball', 6]], false);
  const rec = await venue('Demo Rec Center', 'North Andover', 'rec_center', 42.692, -71.128, true, [['basketball', 1], ['volleyball', 1]]);
  const park = await venue('Demo Mill Park', 'Andover', 'park', 42.655, -71.138, false, [['basketball', 2]]);
  const beach = await venue('Demo Lake Courts', 'North Andover', 'park', 42.703, -71.11, false, [['volleyball', 2], ['pickleball', 4]]);
  await venue('Demo School Courts', 'Andover', 'school', 42.647, -71.156, false, [['basketball', 4]]);

  for (const [id, who, cents, note, join] of [[north, 'members_or_day_pass', 1500, 'Day pass at the front desk', 'walk_in'], [rec, 'residents', null, null, 'sign_up']] as const) {
    await db.sql(`insert into public.gyms (venue_id, phone, website) values ($1, '978-555-0100', 'https://gym.example')`, [id]);
    await db.sql(`insert into public.entry_rules (gym_id, who, price_cents, price_note, age_min, how_to_join) values ($1, $2, $3, $4, 18, $5)`, [id, who, cents, note, join]);
  }
  const [now] = await db.sql(`select extract(dow from now() at time zone 'America/New_York')::int as day, extract(hour from now() at time zone 'America/New_York')::int as hour`);
  const time = (hour: number, minute = 0) => `${String(((hour % 24) + 24) % 24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  const session = (gym: string, sport: string | null, title: string, day: number, from: string, to: string, daysAgo = 3) => db.sql(
    `insert into public.sessions (gym_id, sport, title, space, weekday, starts_local, ends_local, starts_on, status, source_url, last_verified_at)
     values ($1, $2, $3, 'Main gym', $4, $5, $6, '2026-01-01', 'published', 'https://gym.example/schedule', now() - make_interval(days => $7))`, [gym, sport, title, (now.day + day) % 7, from, to, daysAgo]);
  for (const day of [0, 2, 4]) await session(north, 'basketball', 'Open basketball', day, time(now.hour - 1), time(now.hour + 1, 30));
  for (const day of [0, 1, 3, 5]) await session(north, 'pickleball', 'Open pickleball', day, '08:00', '11:00', 25);
  for (const day of [1, 3, 6]) await session(rec, 'volleyball', 'Adult open volleyball', day, '19:00', '21:30');
  for (const day of [1, 2, 6]) await session(rec, null, 'Open gym', day, '12:00', '14:00');

  const game = async (hostAt: number, place: string, sport: string, start: string, limit: number, players: number, extra: Record<string, unknown> = {}) => {
    const all = { level: 'any', note: null, cost: null, weekly: false, minimum: 4, ...extra } as any;
    const id = await db.pg.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: people[hostAt] })]);
      const { rows } = await tx.query<any>(`select public.host_game($1, $2, date_trunc('hour', now()) + $3::interval, date_trunc('hour', now()) + $3::interval + interval '2 hours', $4, $5, $6, $7, $8, $9) as id`,
        [place, sport, start, limit, all.minimum, all.level, all.note, all.cost, all.weekly]);
      return rows[0].id as string;
    });
    for (const player of people.filter((_, i) => i !== hostAt).slice(0, players - 1)) {
      await db.sql(`insert into public.game_players (game_id, user_id, status) values ($1, $2, case when (select players_in from public.games where id = $1) < $3 then 'in' else 'waiting' end)`, [id, player, limit]);
    }
    return id;
  };
  await game(0, park, 'basketball', '2 hours', 10, 7, { note: 'Full court if we get ten', minimum: 6 });
  await game(1, beach, 'volleyball', '26 hours', 12, 5, { weekly: true, level: 'intermediate' });
  await game(2, rec, 'volleyball', '30 hours', 12, 12, { level: 'advanced', cost: 500 });
  await game(3, beach, 'pickleball', '50 hours', 4, 2, { level: 'beginner', cost: 0 });
  for (const player of people.slice(4, 8)) await db.sql(`insert into public.check_ins (user_id, venue_id, sport, is_here, expires_at) values ($1, $2, 'basketball', true, now() + interval '80 minutes')`, [player, north]);
}
