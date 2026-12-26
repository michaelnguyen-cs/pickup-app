import { describe, expect, it } from 'vitest';
import { placesFrom, type Element } from '../../scripts/osm';

const square = (name: string, s: number, w: number, n: number, e: number): Element => ({
  type: 'relation', id: Math.round(s * 1000), tags: { name }, members: [
    { type: 'way', role: 'outer', geometry: [{ lat: s, lon: w }, { lat: s, lon: e }, { lat: n, lon: e }] },
    { type: 'way', role: 'outer', geometry: [{ lat: n, lon: e }, { lat: n, lon: w }, { lat: s, lon: w }] }],
});
const towns = [square('Andover', 42.6, -71.2, 42.7, -71.1), square('Lawrence', 42.7, -71.2, 42.8, -71.1)];
const park: Element = { type: 'way', id: 9, tags: { leisure: 'park', name: 'Mill Park' }, bounds: { minlat: 42.65, minlon: -71.15, maxlat: 42.66, maxlon: -71.14 } };
const court = (id: number, lat: number, lon: number, tags: Record<string, string> = {}): Element => ({ type: 'way', id, tags: { leisure: 'pitch', sport: 'basketball', ...tags }, center: { lat, lon } });
const run = (courts: Element[], areas = [park]) => placesFrom(courts, areas, towns, 'MA');

describe('courts from OpenStreetMap', () => {
  it('makes one place out of every court in a park, with a count per sport', () => {
    const { places } = run([court(1, 42.655, -71.145), court(2, 42.6551, -71.1451), court(3, 42.656, -71.144, { sport: 'tennis;pickleball', courts: '4' })]);
    expect(places).toHaveLength(1);
    expect(places[0]).toMatchObject({ source_id: 'way/9', name: 'Mill Park', kind: 'park', town: 'Andover', state: 'MA', courts: [{ sport: 'basketball', court_count: 2 }, { sport: 'pickleball', court_count: 4 }] });
  });
  it('joins loose courts that are next to each other and names them by town', () => {
    const { places } = run([court(1, 42.75, -71.15), court(2, 42.7503, -71.15), court(3, 42.76, -71.15)], []);
    expect(places.map((p) => [p.name, p.town, p.courts[0].court_count])).toEqual([['Lawrence basketball court', 'Lawrence', 2], ['Lawrence basketball court', 'Lawrence', 1]]);
  });
  it('never guesses lights, surface or indoor', () => {
    const [p] = run([court(1, 42.655, -71.145, { lit: 'yes', surface: 'asphalt' }), court(2, 42.655, -71.145)]).places;
    expect([p.courts[0].has_lights, p.courts[0].surface, p.is_indoor]).toEqual([null, null, null]);
    expect(run([court(1, 42.655, -71.145, { lit: 'no', indoor: 'yes' })]).places[0]).toMatchObject({ is_indoor: true, courts: [{ has_lights: false }] });
  });
  it('leaves out private courts and anything outside the towns', () => {
    expect(run([court(1, 42.655, -71.145, { access: 'private' }), court(2, 40, -70)])).toEqual({ places: [], skipped: { privateCourts: 1, noTown: 1 } });
  });
  it('gives the same ids whatever order the data arrives in', () => {
    const courts = [court(5, 42.75, -71.15), court(4, 42.7503, -71.15)];
    expect(run(courts, []).places[0].source_id).toBe(run([...courts].reverse(), []).places[0].source_id);
  });
});
