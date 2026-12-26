// Which pins the map shows. The list and the map always use the same items.
import type { Bounds, CourtPin, Item, Sport, State } from '../lib/api';

export type Pin =
  | { type: 'town'; key: string; latitude: number; longitude: number; label: string; count: number }
  | { type: 'venue'; key: string; latitude: number; longitude: number; label: string; count: number; state: State; sport: Sport | null }
  | { type: 'court'; key: string; latitude: number; longitude: number; label: string };

export const RANK: State[] = ['live', 'confirmed', 'scheduled', 'planned'];
export const TOWN_ZOOM = 10; // farther out than this, pins group by town
export const COURT_ZOOM = 13; // closer than this, empty courts show too
const MOST_PINS = 40;

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) groups.set(key(row), [...(groups.get(key(row)) ?? []), row]);
  return groups;
}
const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

export function pinsFor(items: Item[], courts: CourtPin[], zoom: number, showCourts: boolean): Pin[] {
  if (zoom < TOWN_ZOOM) {
    return [...groupBy(items, (i) => i.town)].map(([town, rows]) => ({
      type: 'town', key: `town-${town}`, label: town, count: rows.length, latitude: average(rows.map((r) => r.latitude)), longitude: average(rows.map((r) => r.longitude)),
    }));
  }
  const busy: Pin[] = [...groupBy(items, (i) => i.venue_id)].map(([id, rows]) => {
    const top = [...rows].sort((a, b) => RANK.indexOf(a.state) - RANK.indexOf(b.state) || a.starts_at.localeCompare(b.starts_at))[0];
    return { type: 'venue' as const, key: id, latitude: top.latitude, longitude: top.longitude, label: top.venue_name, count: rows.length, state: top.state, sport: top.sport };
  }).sort((a, b) => RANK.indexOf(a.state) - RANK.indexOf(b.state)).slice(0, MOST_PINS);
  if (!showCourts && zoom < COURT_ZOOM) return busy;
  const taken = new Set(busy.map((p) => p.key));
  const empty: Pin[] = courts.filter((c) => !taken.has(c.venue_id)).map((c) => ({ type: 'court', key: c.venue_id, latitude: c.latitude, longitude: c.longitude, label: c.name }));
  return [...busy, ...empty];
}

/** A box around a point, wide enough for a short drive. */
export function boundsAround(latitude: number, longitude: number, milesOut = 12): Bounds {
  const lat = milesOut / 69;
  const lng = lat / Math.cos((latitude * Math.PI) / 180);
  return { south: latitude - lat, north: latitude + lat, west: longitude - lng, east: longitude + lng };
}

export function metersBetween(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2
    + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2;
  return 12_742_000 * Math.asin(Math.sqrt(h));
}
