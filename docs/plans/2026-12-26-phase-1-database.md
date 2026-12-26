# Phase 1 database plan (build plan tasks 0.1, 1.1 and 1.3)

**Goal:** a new, empty Pick-Up database whose rules are proven by tests, with weekly gym sessions that show the right time on the right day.

**Spec:** the "Pick-Up product blueprint" doc, tabs *Tab 1* (data model, hard problems) and *Build plan*.

**Approach:** plain SQL migrations in `supabase/migrations`. Tests run every migration, in order, against an in-memory Postgres (PGlite with PostGIS), so `npm test` works on Windows with no Docker. The same files are then applied to the Supabase test project.

Tasks 1.2 (court import), 1.4 (schedule reader) and 1.5 (weekly web list and join link) are separate pieces of software and each get their own plan.

## Rules for every migration

- Nothing is public by default. Each table and function is opened on purpose.
- Every table in `public` has row level security on.
- Any function that bypasses row level security checks the caller first, and is on the allowlist in `tests/db/access.test.ts`.
- Unknown is stored as unknown. A missing price is null, never 0. A missing indoor value is null, never false.
- Repeating times are local time plus the gym's time zone. Only dated games store an absolute time.
- Never edit a migration that has been applied. Add a new one.
- Errors raised for the app are short stable keys, such as `game_full`.

## Tasks

### 1. Archive and test harness
Files: `README.md`, `package.json`, `vitest.config.mts`, `tests/db/helpers.ts`
- Tag the old app `v1-prototype`. Work on branch `rebuild`. Remove the old SQL (it stays in the tag).
- `startDatabase()` boots Postgres with the roles, `auth` schema and default grants Supabase uses, then runs all migrations.
- `db.as(role, userId).query(sql, params)` runs as that person.

### 2. People and admins
File: `supabase/migrations/20261226000100_people.sql`
- Tables `sports`, `profiles`, `admins`, `change_log`.
- `confirm_adult()`. A player can edit only their name, town and sports. Photos stay closed until the app stores its own uploads.

### 3. Places
File: `supabase/migrations/20261226000200_places.sql`
- Tables `venues`, `courts`, `gyms`.

### 4. Schedules and approval
File: `supabase/migrations/20261226000300_schedules.sql`
- Tables `schedule_sources`, `schedule_versions`, `sessions`, `session_exceptions`, `entry_rules`.
- `publish_schedule_version(version, replaces, confirm_empty)` and `reject_schedule_version(version, reason)`, admins only.

### 5. Games
File: `supabase/migrations/20261226000400_games.sql`
- Tables `games`, `game_players`.
- `host_game`, `cancel_game`, `join_game`, `leave_game`, `my_games`, `game_roster`.
- Weekly runs, waitlists and confirmations are Phase 3.

### 6. What's on
File: `supabase/migrations/20261226000500_upcoming_sessions.sql`
- `upcoming_sessions(from, to, sports, map area, gym)` returns dated sessions with entry rules, source and checked date.

## Old bugs pinned here

| Old bug | Test |
| --- | --- |
| Any signed-in user could publish a schedule | `access.test.ts`: a normal account is refused on every admin action |
| Age check and blocked venues could be skipped | `access.test.ts`: games cannot be written directly; `games.test.ts`: host rules |
| Another person's game shown as yours | `games.test.ts`: my_games with two accounts |
| Every run showed "Free" | `sessions.test.ts`: an unknown price stays unknown |
| Expired schedules stayed visible | `sessions.test.ts`: a session disappears after its end date |

## Review focus

- A holiday schedule that overlaps the normal one: the holiday one wins on its dates, then the normal one returns.
- A gym closed for the whole holiday week: an empty schedule can be published, but only on purpose.
- A session that runs past midnight.
- The night the clocks change.
- A game with one spot left and two people joining.

## Decisions made while building

| Decision | Why | If it turns out wrong |
| --- | --- | --- |
| Hosting and joining one-off games is built now | The access rules could not be proven without it | Small functions to adjust in Phase 3 |
| Hosting does not check that the venue has a court for that sport | OpenStreetMap may not list every court | Someone can post volleyball at a tennis park, so add a warning in the app |
| When two published schedules overlap, the shorter one wins | A holiday week should replace the normal week without editing it | An admin has to list the version being replaced |
| An empty schedule is published only on purpose | Otherwise a failed read could wipe a gym's week | One extra tap for a closed week |
| Cancelled sessions are left out of the list | Simplest honest result | Players see nothing instead of "cancelled today" |
| Deleting an account leaves its hosted games with no host | Players still need to see the game | Phase 4.2 has to cancel or hand over those games |

## Left for later

- `upcoming_sessions` returns at most 200 rows and does not say when it stops early. The weekly list (1.5) has to ask by town or map area.
- Two people taking the last spot at the same moment is prevented by a row lock, but the in-memory database cannot test it. Check it on the Supabase test project.
- There is no limit yet on how many games one person can host.

## Where it has been applied

The Supabase test project `pickup-test` has files 1 to 3. Files 4 and 5 are waiting for approval. Supabase gives each file its own version number, so rename all five local files to match once the last two are in.
