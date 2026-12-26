// Loads basketball, volleyball and pickleball courts from OpenStreetMap.
//   npm run courts              downloads, writes scripts/output/courts.csv, changes nothing
//   npm run courts -- --write   also loads them into the database in scripts/.env
//   add --state US-NH for another state, or --again to download fresh data
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { placesFrom, type Element } from './osm';

const args = process.argv.slice(2);
const state = args.includes('--state') ? args[args.indexOf('--state') + 1] : 'US-MA';
const OUT = 'scripts/output';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function download(name: string, body: string): Promise<Element[]> {
  const file = `${OUT}/osm-${state}-${name}.json`;
  if (existsSync(file) && !args.includes('--again')) return JSON.parse(readFileSync(file, 'utf8')).elements;
  const query = `[out:json][timeout:300];area["ISO3166-2"="${state}"]["admin_level"="4"]->.s;${body}`;
  for (let attempt = 1; attempt <= 4; attempt++) {
    console.log(`Downloading ${name}${attempt > 1 ? `, try ${attempt}` : ''}...`);
    const res = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: query }), headers: { 'user-agent': 'pickup-app court import (github.com/michaelnguyen-cs/pickup-app)' } }).catch(() => null);
    if (res?.ok) {
      const data = await res.json();
      if (data.elements?.length && !data.remark) { writeFileSync(file, JSON.stringify(data)); return data.elements; }
    }
    await sleep(attempt * 20_000); // the free server asks people to wait when it is busy
  }
  throw new Error(`OpenStreetMap didn't answer for ${name}. Try again in a few minutes.`);
}

async function main() {
  if (!/^US-[A-Z]{2}$/.test(state)) throw new Error('--state looks like US-MA');
  mkdirSync(OUT, { recursive: true });
  const sport = '["sport"~"(^|;) *(basketball|volleyball|pickleball) *(;|$)"]';
  const courts = await download('courts', `nwr["leisure"="pitch"]${sport}(area.s);out tags center;`);
  const areas = await download('parks', `(nwr["leisure"~"^(park|playground|recreation_ground|sports_centre)$"]["name"](area.s);nwr["landuse"="recreation_ground"]["name"](area.s);nwr["amenity"~"^(school|college|university|community_centre)$"]["name"](area.s););out tags bb;`);
  const towns = await download('towns', `rel["boundary"="administrative"]["admin_level"="8"](area.s);out geom;`);
  const { places, skipped } = placesFrom(courts, areas, towns, state.slice(3));

  const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  writeFileSync(`${OUT}/courts.csv`, ['name,town,kind,sports,courts,latitude,longitude,openstreetmap',
    ...places.map((p) => [p.name, p.town, p.kind, p.courts.map((c) => c.sport).join(' '), p.courts.map((c) => c.court_count).join(' '), p.latitude, p.longitude, `https://www.openstreetmap.org/${p.source_id}`].map(cell).join(','))].join('\n'));
  console.log(`\n${courts.length} courts on OpenStreetMap became ${places.length} places in ${new Set(places.map((p) => p.town)).size} towns.`);
  for (const s of ['basketball', 'volleyball', 'pickleball']) console.log(`  ${s}: ${places.filter((p) => p.courts.some((c) => c.sport === s)).length} places`);
  console.log(`Left out: ${skipped.privateCourts} private courts, ${skipped.noTown} places outside any town.\nThe full list is in ${OUT}/courts.csv.`);

  if (!args.includes('--write')) return console.log('\nNothing was changed. Check 30 courts you know, then run: npm run courts -- --write');
  if (existsSync('scripts/.env')) process.loadEnvFile('scripts/.env');
  const { SUPABASE_URL: url, SUPABASE_SECRET_KEY: key } = process.env;
  if (!url || !key) throw new Error('Copy scripts/.env.example to scripts/.env and fill it in first.');
  console.log(`\nLoading into ${url}`);
  const db = createClient(url, key, { auth: { persistSession: false } });
  const sum = { added: 0, already_here: 0, courts_added: 0 };
  const close: { osm: string; ours: string }[] = [];
  for (let i = 0; i < places.length; i += 200) {
    const { data, error } = await db.rpc('import_courts', { p_places: places.slice(i, i + 200) });
    if (error) throw new Error(error.message);
    for (const k of Object.keys(sum) as (keyof typeof sum)[]) sum[k] += data[0][k];
    close.push(...data[0].too_close);
  }
  console.log(`Added ${sum.added} places and ${sum.courts_added} courts. ${sum.already_here} were already there.`);
  for (const c of close) console.log(`  Skipped "${c.osm}": you already have "${c.ours}" there.`);
}
main().catch((e) => { console.error(`\n${e.message}`); process.exit(1); });
