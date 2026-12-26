import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startDatabase, TestDb } from './helpers';

let db: TestDb;
beforeAll(async () => { db = await startDatabase(); });
afterAll(async () => { await db?.close(); });
beforeEach(() => db.begin());
afterEach(() => db.rollback());

/** What a visitor sees between two moments, as "2027-03-08 19:00-21:00 Title" in the gym's own time. */
async function seen(from: string, to: string, extra = '', params: unknown[] = []): Promise<string[]> {
  const rows = await db.as('anon').query(
    `select to_char(starts_at at time zone 'America/New_York', 'YYYY-MM-DD HH24:MI') || '-' ||
            to_char(ends_at at time zone 'America/New_York', 'HH24:MI') || ' ' || title as line
     from public.upcoming_sessions(p_from => $1, p_to => $2 ${extra})`,
    [from, to, ...params],
  );
  return rows.map((r) => r.line);
}

/** A schedule for one source, still waiting for approval. */
async function draft(source: string, gym: string, startsOn: string, endsOn: string | null, title: string | null): Promise<string> {
  const [version] = await db.sql(
    `insert into public.schedule_versions (source_id, starts_on, ends_on) values ($1, $2, $3) returning id`, [source, startsOn, endsOn]);
  if (title) {
    await db.sql(
      `insert into public.sessions (gym_id, schedule_version_id, sport, title, weekday, starts_local, ends_local, starts_on, ends_on)
       values ($1, $2, 'basketball', $3, 1, '19:00', '21:00', $4, $5)`, [gym, version.id, title, startsOn, endsOn]);
  }
  return version.id;
}
async function source(gym: string, permission = 'allowed'): Promise<string> {
  const [row] = await db.sql(
    `insert into public.schedule_sources (gym_id, page_url, kind, permission) values ($1, 'https://gym.example/schedules', 'pdf', $2) returning id`, [gym, permission]);
  return row.id;
}
const publish = (admin: string, version: string, extra = '', params: unknown[] = []) =>
  db.as('authenticated', admin).query(`select public.publish_schedule_version(p_version_id => $1 ${extra})`, [version, ...params]);

describe('weekly sessions', () => {
  it('stays at 7 p.m. when the clocks change on March 14, 2027', async () => {
    await db.session(await db.gym());
    expect(await seen('2027-03-07T05:00Z', '2027-03-17T04:00Z')).toEqual([
      '2027-03-08 19:00-21:00 Open basketball',
      '2027-03-15 19:00-21:00 Open basketball',
    ]);
    const utc = await db.as('anon').query(
      `select to_char(starts_at at time zone 'UTC', 'MM-DD HH24:MI') as utc from public.upcoming_sessions('2027-03-07T05:00Z', '2027-03-17T04:00Z')`);
    expect(utc.map((r) => r.utc)).toEqual(['03-09 00:00', '03-15 23:00']); // an hour apart in absolute time
  });

  it('keeps a late session on its own evening, even when it is already tomorrow in UTC', async () => {
    await db.session(await db.gym(), { starts_local: '21:00', ends_local: '22:30' });
    // Monday, February 1, seen at 9:30 p.m. in Andover
    expect(await seen('2027-02-02T02:30Z', '2027-02-02T05:00Z')).toEqual(['2027-02-01 21:00-22:30 Open basketball']);
  });

  it('handles a session that runs past midnight', async () => {
    await db.session(await db.gym(), { starts_local: '22:00', ends_local: '00:30' });
    expect(await seen('2027-02-02T05:15Z', '2027-02-02T06:00Z')).toEqual(['2027-02-01 22:00-00:30 Open basketball']);
    expect(await seen('2027-02-02T05:45Z', '2027-02-02T06:00Z')).toEqual([]);
  });

  it('disappears the day after its end date', async () => {
    await db.session(await db.gym(), { ends_on: '2027-02-08' });
    expect(await seen('2027-02-01T05:00Z', '2027-02-28T05:00Z')).toEqual([
      '2027-02-01 19:00-21:00 Open basketball', '2027-02-08 19:00-21:00 Open basketball',
    ]);
  });

  it('hides during the closed season, including one that wraps the new year', async () => {
    await db.session(await db.gym(), { season_start_month: 11, season_end_month: 1, starts_on: '2026-12-01' });
    expect(await seen('2027-01-24T05:00Z', '2027-02-10T05:00Z')).toEqual(['2027-01-25 19:00-21:00 Open basketball']);
  });
});

describe('one-off changes', () => {
  it('cancels one date and leaves the rest alone', async () => {
    const id = await db.session(await db.gym());
    await db.sql(`insert into public.session_exceptions (session_id, on_date, kind, reason) values ($1, '2027-02-08', 'cancelled', 'Tournament')`, [id]);
    expect(await seen('2027-02-01T05:00Z', '2027-02-17T05:00Z')).toEqual([
      '2027-02-01 19:00-21:00 Open basketball', '2027-02-15 19:00-21:00 Open basketball',
    ]);
  });

  it('moves one date to a new time', async () => {
    const id = await db.session(await db.gym());
    await db.sql(
      `insert into public.session_exceptions (session_id, on_date, kind, new_starts_local, new_ends_local) values ($1, '2027-02-08', 'changed', '20:00', '21:30')`, [id]);
    expect(await seen('2027-02-01T05:00Z', '2027-02-10T05:00Z')).toEqual([
      '2027-02-01 19:00-21:00 Open basketball', '2027-02-08 20:00-21:30 Open basketball',
    ]);
  });
});

describe('trust', () => {
  it('cannot publish a session with no source or no checked date', async () => {
    const gym = await db.gym();
    await expect(db.session(gym, { source_url: null })).rejects.toThrow(/published_sessions_are_sourced/);
  });

  it('flags a session after 21 days without a check and hides it after 45', async () => {
    const gym = await db.gym();
    await db.session(gym, { title: 'Fresh', verified_days_ago: 5 });
    await db.session(gym, { title: 'Aging', verified_days_ago: 22, starts_local: '20:00' });
    await db.session(gym, { title: 'Stale', verified_days_ago: 46 });
    const rows = await db.as('anon').query(`select title, needs_recheck from public.upcoming_sessions('2027-02-01T05:00Z', '2027-02-02T05:00Z')`);
    expect(rows).toEqual([{ title: 'Fresh', needs_recheck: false }, { title: 'Aging', needs_recheck: true }]);
  });

  it('keeps an unknown price unknown, and never calls it free', async () => {
    const gym = await db.gym();
    await db.session(gym);
    const [row] = await db.as('anon').query(`select price_cents, who, how_to_join from public.upcoming_sessions('2027-02-01T05:00Z', '2027-02-02T05:00Z')`);
    expect(row).toEqual({ price_cents: null, who: 'unknown', how_to_join: 'unknown' });
  });

  it("uses the gym's entry rules, except where the session has its own", async () => {
    const gym = await db.gym();
    const session = await db.session(gym);
    await db.sql(`insert into public.entry_rules (gym_id, who, price_cents, how_to_join) values ($1, 'members_or_day_pass', 1500, 'walk_in')`, [gym]);
    await db.sql(`insert into public.entry_rules (session_id, how_to_join, age_min) values ($1, 'sign_up', 18)`, [session]);
    const [row] = await db.as('anon').query(`select who, price_cents, how_to_join, age_min from public.upcoming_sessions('2027-02-01T05:00Z', '2027-02-02T05:00Z')`);
    expect(row).toEqual({ who: 'members_or_day_pass', price_cents: 1500, how_to_join: 'sign_up', age_min: 18 });
  });
});

describe('finding sessions', () => {
  const NIGHT = ['2027-02-01T05:00Z', '2027-02-02T05:00Z'] as const;

  it('filters by sport, and still offers open gym where no sport is named', async () => {
    const gym = await db.gym();
    await db.session(gym);
    await db.session(gym, { sport: 'volleyball', title: 'Open volleyball', starts_local: '19:30' });
    await db.session(gym, { sport: null, title: 'Open gym', starts_local: '20:00' });
    expect(await seen(...NIGHT, `, p_sports => '{volleyball}'`)).toEqual(['2027-02-01 19:30-21:00 Open volleyball', '2027-02-01 20:00-21:00 Open gym']);
    expect(await seen(...NIGHT, `, p_sports => '{volleyball}', p_include_open_gym => false`)).toEqual(['2027-02-01 19:30-21:00 Open volleyball']);
  });

  it('returns only what is inside the map area', async () => {
    await db.session(await db.gym({ latitude: 42.66, longitude: -71.14 }), { title: 'Andover' });
    await db.session(await db.gym({ latitude: 42.35, longitude: -71.16 }), { title: 'Brighton' });
    expect(await seen(...NIGHT, `, p_south => 42.6, p_west => -71.3, p_north => 42.8, p_east => -71.0`)).toEqual(['2027-02-01 19:00-21:00 Andover']);
  });

  it('refuses a search longer than 31 days', async () => {
    await expect(seen('2027-02-01T05:00Z', '2027-03-20T05:00Z')).rejects.toThrow(/range_too_long/);
  });
});

describe('approving a schedule', () => {
  it('publishes the sessions with their source and checked date', async () => {
    const [admin, gym] = [await db.person({ admin: true }), await db.gym()];
    const version = await draft(await source(gym), gym, '2027-01-04', '2027-03-21', 'Winter');
    expect(await seen('2027-02-01T05:00Z', '2027-02-02T05:00Z')).toEqual([]);
    await publish(admin, version);
    expect(await seen('2027-02-01T05:00Z', '2027-02-02T05:00Z')).toEqual(['2027-02-01 19:00-21:00 Winter']);
    const [row] = await db.sql(`select source_url, last_verified_at is not null as checked from public.sessions`);
    expect(row).toEqual({ source_url: 'https://gym.example/schedules', checked: true });
  });

  it('lets a holiday schedule take over its dates, then brings the normal one back', async () => {
    const [admin, gym] = [await db.person({ admin: true }), await db.gym()];
    const from = await source(gym);
    await publish(admin, await draft(from, gym, '2027-01-04', '2027-03-21', 'Winter'));
    await publish(admin, await draft(from, gym, '2027-02-15', '2027-02-21', 'Vacation week'));
    expect(await seen('2027-02-08T05:00Z', '2027-02-24T05:00Z')).toEqual([
      '2027-02-08 19:00-21:00 Winter', '2027-02-15 19:00-21:00 Vacation week', '2027-02-22 19:00-21:00 Winter',
    ]);
  });

  it('can publish a week with nothing on, but only on purpose', async () => {
    const [admin, gym] = [await db.person({ admin: true }), await db.gym()];
    const from = await source(gym);
    await publish(admin, await draft(from, gym, '2027-01-04', '2027-03-21', 'Winter'));
    const closed = await draft(from, gym, '2027-02-15', '2027-02-21', null);
    await expect(publish(admin, closed)).rejects.toThrow(/no_sessions/);
    await publish(admin, closed, ', p_confirm_empty => true');
    expect(await seen('2027-02-08T05:00Z', '2027-02-24T05:00Z')).toEqual(['2027-02-08 19:00-21:00 Winter', '2027-02-22 19:00-21:00 Winter']);
  });

  it('replaces an old version when told to', async () => {
    const [admin, gym] = [await db.person({ admin: true }), await db.gym()];
    const from = await source(gym);
    const old = await draft(from, gym, '2027-01-04', '2027-03-21', 'Old');
    await publish(admin, old);
    await publish(admin, await draft(from, gym, '2027-01-04', '2027-04-04', 'Corrected'), ', p_replaces => $2', [[old]]);
    expect(await seen('2027-02-01T05:00Z', '2027-02-02T05:00Z')).toEqual(['2027-02-01 19:00-21:00 Corrected']);
    expect(await db.sql(`select status from public.schedule_versions where id = $1`, [old])).toEqual([{ status: 'replaced' }]);
  });

  it('cannot approve twice, approve a rejected one, or list a gym that said no', async () => {
    const [admin, gym] = [await db.person({ admin: true }), await db.gym()];
    const from = await source(gym);
    const version = await draft(from, gym, '2027-01-04', '2027-03-21', 'Winter');
    await publish(admin, version);
    await expect(publish(admin, version)).rejects.toThrow(/not_a_draft/);
    const bad = await draft(from, gym, '2027-01-04', '2027-03-21', 'Misread');
    await db.as('authenticated', admin).query(`select public.reject_schedule_version($1, 'Wrong days')`, [bad]);
    await expect(publish(admin, bad)).rejects.toThrow(/not_a_draft/);
    const refused = await draft(await source(gym, 'refused'), gym, '2027-01-04', null, 'Private');
    await expect(publish(admin, refused)).rejects.toThrow(/gym_said_no/);
  });
});
