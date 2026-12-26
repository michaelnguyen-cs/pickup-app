# Pick-Up

Find a game. Show up. Play.

Pick-Up shows where you can play pickup basketball, volleyball and pickleball: checked open gym times, who can get in and what it costs, and games hosted by other players. It launches first in one part of Massachusetts.

## Status

Not released. The `rebuild` branch replaces an earlier prototype, which is kept under the tag `v1-prototype`.

| Part | State |
| --- | --- |
| Database, access rules, alerts and timers | Built, tested |
| App for iPhone, Android and the web | Built. Tested in a browser, not yet on phones |
| Admin pages for places, schedules, corrections and reports | Built, tested |
| Court import from OpenStreetMap | Built. Not yet run on real data |
| Reading gym schedules automatically | Not built. An admin types them in |

## How it stays trustworthy

- **Nothing goes public unchecked.** A gym schedule is a draft until an admin publishes it.
- **Every session has a source and a checked date.** It is flagged after 21 days without a check and hidden after 45.
- **Unknown is shown as unknown.** A missing price is never shown as free.
- **"Live" needs proof.** At least two people have checked in within 150 meters in the last 90 minutes. Locations are checked and never stored.
- **Times follow the place's clock.** A 7 p.m. run stays at 7 p.m. when daylight saving changes.
- **The database enforces the rules, not the app.** The app can only call functions, and each one checks who is asking.

## Try it on your computer

You need Node 22 or newer. Nothing online is needed except map tiles.

```bash
npm install
npm run local        # a local database with made-up games, in one window
npm run web:local    # the app, in another window
```

Sign in with any email and the code `123456`. Use `admin@demo.test` to see the admin pages.

## Tests

```bash
npm test             # database rules, times, wording, map pins and court import
npm run test:flows   # full flows in a real browser, needs Google Chrome
npm run typecheck
```

## Layout

| Folder | What it holds |
| --- | --- |
| `src/` | The app (Expo, React Native, TypeScript) |
| `supabase/migrations/` | The database, one file per step, applied in order |
| `supabase/functions/` | The sender for phone alerts |
| `api/` | Link previews for shared games |
| `scripts/` | The court import |
| `tests/` | Database, app and browser tests, and the local server |
| `docs/` | Setup steps and coding plans |

To put it online, follow [docs/setup.md](docs/setup.md).

## Credits

Court locations and map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the Open Database License. Map tiles by [OpenFreeMap](https://openfreemap.org).

Built with Claude Code. Product, data and testing by Michael Nguyen.
