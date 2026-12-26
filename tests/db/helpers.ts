/// <reference types="node" />
// Boots an in-memory Postgres that behaves like a new Supabase project, then
// runs every file in supabase/migrations in order.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';

export type Role = 'anon' | 'authenticated' | 'service_role';
type Row = Record<string, any>;

const MIGRATIONS = join(__dirname, '..', '..', 'supabase', 'migrations');

// The parts of Supabase our migrations rely on. Supabase opens new tables and
// functions to the API roles by default, so the stub does too. Migrations have
// to close them again, and the access tests prove that they did.
const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema extensions;
  grant usage on schema extensions to anon, authenticated, service_role;
  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$
    select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
  $$;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

export class TestDb {
  constructor(readonly pg: PGlite) {}

  /** Runs as the database owner, with no access rules. For test setup only. */
  async sql(text: string, params: unknown[] = []): Promise<Row[]> {
    return (await this.pg.query<Row>(text, params)).rows;
  }

  /** Runs as a visitor (anon), a signed-in person, or the server. */
  as(role: Role, userId: string | null = null) {
    return {
      query: async (text: string, params: unknown[] = []): Promise<Row[]> => {
        const claims = JSON.stringify(userId ? { sub: userId, role } : { role });
        await this.pg.exec('savepoint person');
        try {
          await this.pg.query(`select set_config('request.jwt.claims', $1, true)`, [claims]);
          await this.pg.exec(`set local role ${role}`);
          const result = await this.pg.query<Row>(text, params);
          await this.pg.exec(`reset role; select set_config('request.jwt.claims', '', true); release savepoint person`);
          return result.rows;
        } catch (error) {
          await this.pg.exec('rollback to savepoint person; release savepoint person');
          throw error;
        }
      },
    };
  }

  begin() { return this.pg.exec('begin'); }
  rollback() { return this.pg.exec('rollback'); }
  close() { return this.pg.close(); }

  // ── Setup shortcuts ─────────────────────────────────────────────────────

  async person(options: { adult?: boolean; admin?: boolean; suspended?: boolean; name?: string } = {}): Promise<string> {
    const id = randomUUID();
    await this.sql(`insert into auth.users (id, email) values ($1, $2)`, [id, `${id}@example.test`]);
    await this.sql(
      `update public.profiles set first_name = $2, adult_confirmed_at = $3, suspended_at = $4 where id = $1`,
      [id, options.name ?? 'Test', options.adult === false ? null : new Date(), options.suspended ? new Date() : null],
    );
    if (options.admin) await this.sql(`insert into public.admins (user_id) values ($1)`, [id]);
    return id;
  }

  async venue(overrides: Row = {}): Promise<string> {
    const v = { name: 'Test Park', town: 'Andover', latitude: 42.66, longitude: -71.14, status: 'active', hosting_allowed: true, ...overrides };
    const [row] = await this.sql(
      `insert into public.venues (name, town, latitude, longitude, status, hosting_allowed, source)
       values ($1, $2, $3, $4, $5, $6, 'manual') returning id`,
      [v.name, v.town, v.latitude, v.longitude, v.status, v.hosting_allowed],
    );
    return row.id;
  }

  async gym(overrides: Row = {}): Promise<string> {
    const id = await this.venue({ name: 'Test Gym', ...overrides });
    await this.sql(`insert into public.gyms (venue_id, time_zone) values ($1, $2)`, [id, overrides.time_zone ?? 'America/New_York']);
    return id;
  }

  /** A published weekly session. Weekday 0 is Sunday. Defaults to Monday, 7 to 9 p.m. */
  async session(gymId: string, overrides: Row = {}): Promise<string> {
    const s = {
      sport: 'basketball', title: 'Open basketball', weekday: 1, starts_local: '19:00', ends_local: '21:00',
      starts_on: '2027-01-01', ends_on: null, season_start_month: null, season_end_month: null, status: 'published',
      source_url: 'https://gym.example/schedule', verified_days_ago: 0, schedule_version_id: null, ...overrides,
    };
    const [row] = await this.sql(
      `insert into public.sessions (gym_id, sport, title, weekday, starts_local, ends_local, starts_on, ends_on,
         season_start_month, season_end_month, status, source_url, last_verified_at, schedule_version_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, now() - make_interval(days => $13), $14) returning id`,
      [gymId, s.sport, s.title, s.weekday, s.starts_local, s.ends_local, s.starts_on, s.ends_on,
        s.season_start_month, s.season_end_month, s.status, s.source_url, s.verified_days_ago, s.schedule_version_id],
    );
    return row.id;
  }
}

export async function startDatabase(): Promise<TestDb> {
  const pg = await PGlite.create({ extensions: { postgis } });
  await pg.exec(SUPABASE_STUB);
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    try {
      await pg.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
    } catch (error) {
      throw new Error(`${file}: ${(error as Error).message}`);
    }
  }
  return new TestDb(pg);
}
