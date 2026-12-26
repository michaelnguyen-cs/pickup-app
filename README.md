# Pick-Up

Find a game. Show up. Play.

Pick-Up is a mobile app that shows where you can play pickup basketball, volleyball and pickleball today: checked open gym times, entry rules, and games hosted by other players. It launches first in one part of Massachusetts.

## Status: being rebuilt

The `rebuild` branch is replacing an earlier prototype. It is not released.

| Part | State |
| --- | --- |
| Database, access rules and gym sessions | New, tested |
| App screens in `src/` | Still the prototype. They expect the old database and will be replaced. |
| Court import, schedule reader, share page, reporting | Not built yet |

The prototype is kept under the tag `v1-prototype`. It had known problems: reports were never sent, hosted games could not be seen or joined by others, and a late database change removed the admin check on publishing schedules. The new database fixes the last two, with tests. Reporting is not rebuilt yet.

## How the data stays trustworthy

- **Nothing goes public unchecked.** Schedules read by software are drafts until an admin approves them.
- **Every session has a source and a checked date.** The database refuses to publish one without them, flags it after 21 days and hides it after 45.
- **Unknown is shown as unknown.** A missing price is never displayed as free.
- **Times follow the gym's clock.** A 7 p.m. session stays at 7 p.m. when daylight saving changes.
- **The database enforces the rules, not the app.** Players cannot write games directly. They go through functions that check age, suspension, venue and limits.

## Project layout

| Folder | What it holds |
| --- | --- |
| `src/` | The Expo app (React Native, TypeScript) |
| `supabase/migrations/` | The database, one file per step, applied in order |
| `tests/db/` | Tests that run every migration on an in-memory Postgres |
| `scripts/` | The prototype's venue import, to be replaced |
| `docs/plans/` | The coding plan for each piece of work |

## Running the tests

You need Node 22 or newer. Docker is not needed.

```bash
npm install
npm test            # database rules and session times
npm run typecheck
```

## Credits

Court locations will come from [OpenStreetMap](https://www.openstreetmap.org/copyright), © OpenStreetMap contributors, under the Open Database License.

Built with Claude Code. Product, data and testing by Michael Nguyen.
