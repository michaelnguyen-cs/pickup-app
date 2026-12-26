// Turns OpenStreetMap features into places with courts. No network in here, so it can be tested.
export type Element = { type: 'node' | 'way' | 'relation'; id: number; tags?: Record<string, string>; lat?: number; lon?: number; center?: { lat: number; lon: number };
  bounds?: { minlat: number; minlon: number; maxlat: number; maxlon: number }; members?: { type: string; role: string; geometry?: { lat: number; lon: number }[] }[] };
export type Place = { source_id: string; name: string; kind: string; town: string; state: string; latitude: number; longitude: number; is_indoor: boolean | null; hosting_allowed: boolean;
  courts: { sport: string; court_count: number | null; surface: string | null; has_lights: boolean | null }[] };

const SPORTS = ['basketball', 'volleyball', 'pickleball'];
const keyOf = (e: Element) => `${e.type}/${e.id}`;
const spotOf = (e: Element) => (e.center ? { lat: e.center.lat, lon: e.center.lon } : { lat: e.lat!, lon: e.lon! });
const yesNo = (v: string | undefined) => (v === 'yes' ? true : v === 'no' ? false : null);
/** One shared answer, or null when the map disagrees with itself or does not say. */
const agreed = <T>(values: (T | null)[]): T | null => (values.length && values.every((v) => v !== null && v === values[0]) ? values[0] : null);

function inside(p: { lat: number; lon: number }, town: Element): boolean {
  let odd = false; // ray casting over every outer edge, which works even when the edges are in pieces
  for (const m of town.members ?? []) {
    if (m.role === 'inner' || !m.geometry) continue;
    for (let i = 1; i < m.geometry.length; i++) {
      const [a, b] = [m.geometry[i - 1], m.geometry[i]];
      if (a.lat > p.lat !== b.lat > p.lat && p.lon < ((b.lon - a.lon) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lon) odd = !odd;
    }
  }
  return odd;
}
function kindOf(tags: Record<string, string> = {}): string {
  if (tags.amenity === 'school') return 'school';
  if (['college', 'university'].includes(tags.amenity)) return 'college';
  if (tags.leisure === 'sports_centre' || tags.leisure === 'fitness_centre') return 'gym';
  if (tags.amenity === 'community_centre') return 'rec_center';
  return ['park', 'playground', 'recreation_ground'].includes(tags.leisure ?? tags.landuse) ? 'park' : 'other';
}
const meters = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
  Math.hypot((a.lat - b.lat) * 111_320, (a.lon - b.lon) * 111_320 * Math.cos((a.lat * Math.PI) / 180));

export function placesFrom(courts: Element[], areas: Element[], towns: Element[], state: string): { places: Place[]; skipped: { privateCourts: number; noTown: number } } {
  const skipped = { privateCourts: 0, noTown: 0 };
  const named = areas.filter((a) => a.tags?.name && a.bounds).map((a) => ({ a, size: (a.bounds!.maxlat - a.bounds!.minlat) * (a.bounds!.maxlon - a.bounds!.minlon) })).sort((x, y) => x.size - y.size);
  const groups: { key: string; area: Element | null; courts: Element[] }[] = [];

  for (const court of [...courts].sort((a, b) => keyOf(a).localeCompare(keyOf(b)))) { // same order every run, so the same ids every run
    if (['private', 'no'].includes(court.tags?.access ?? '')) { skipped.privateCourts++; continue; }
    const p = spotOf(court);
    // Courts in the same named park or school are one place. Loose ones join a neighbor within 75 meters.
    const area = named.find(({ a: { bounds: b } }) => p.lat >= b!.minlat && p.lat <= b!.maxlat && p.lon >= b!.minlon && p.lon <= b!.maxlon)?.a ?? null;
    const group = groups.find((g) => (area ? g.area === area : !g.area && meters(spotOf(g.courts[0]), p) < 75));
    if (group) group.courts.push(court); else groups.push({ key: keyOf(area ?? court), area, courts: [court] });
  }

  const places: Place[] = [];
  for (const { key, area, courts: here } of groups) {
    const spots = here.map(spotOf);
    const middle = { lat: spots.reduce((s, p) => s + p.lat, 0) / spots.length, lon: spots.reduce((s, p) => s + p.lon, 0) / spots.length };
    const town = towns.find((t) => inside(middle, t))?.tags?.name;
    if (!town) { skipped.noTown++; continue; }
    const list = SPORTS.map((sport) => ({ sport, on: here.filter((c) => (c.tags?.sport ?? '').split(';').map((s) => s.trim()).includes(sport)) })).filter((s) => s.on.length);
    const own = here.find((c) => c.tags?.name)?.tags?.name;
    places.push({
      source_id: key, name: (area?.tags?.name ?? own ?? `${town} ${list[0].sport} court`).slice(0, 120), kind: kindOf(area?.tags), town, state,
      latitude: Number(middle.lat.toFixed(6)), longitude: Number(middle.lon.toFixed(6)),
      is_indoor: agreed(here.map((c) => yesNo(c.tags?.indoor))),
      hosting_allowed: !here.every((c) => ['permit', 'customers', 'members'].includes(c.tags?.access ?? '')),
      courts: list.map(({ sport, on }) => ({ sport, court_count: Math.min(60, on.reduce((n, c) => n + (Number(c.tags?.courts) || 1), 0)), surface: agreed(on.map((c) => c.tags?.surface ?? null)), has_lights: agreed(on.map((c) => yesNo(c.tags?.lit))) })),
    });
  }
  return { places, skipped };
}
