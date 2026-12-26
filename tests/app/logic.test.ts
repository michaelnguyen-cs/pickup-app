import { describe, expect, it } from 'vitest';
import type { Item } from '../../src/lib/api';
import { atLocal, clock, dayLabel, dayOf, isoDay, timeRange, windowFor } from '../../src/lib/time';
import { ages, costOf, entryLine, priceOf, spots, words } from '../../src/lib/words';
import { boundsAround, metersBetween, pinsFor } from '../../src/map/pins';

describe('time', () => {
  it('keeps 7 p.m. at 7 p.m. on both sides of the clock change', () => {
    expect(atLocal({ year: 2027, month: 3, day: 13 }, 19 * 60).toISOString()).toBe('2027-03-14T00:00:00.000Z');
    expect(atLocal({ year: 2027, month: 3, day: 14 }, 19 * 60).toISOString()).toBe('2027-03-14T23:00:00.000Z');
    expect(atLocal({ year: 2027, month: 11, day: 7 }, 19 * 60).toISOString()).toBe('2027-11-08T00:00:00.000Z');
  });
  it('shows the place’s clock and day, whatever the phone says', () => {
    const late = '2027-01-06T03:30:00Z'; // Tuesday 10:30 p.m. in Massachusetts
    expect(clock(late)).toEqual(['10:30', 'PM']);
    expect(isoDay(dayOf(new Date(late)))).toBe('2027-01-05');
    expect(dayLabel(late, undefined, new Date('2027-01-05T15:00:00Z'))).toBe('Today');
    expect(dayLabel(late, undefined, new Date('2027-01-04T15:00:00Z'))).toBe('Tomorrow');
    expect(dayLabel(late, undefined, new Date('2027-01-02T15:00:00Z'))).toBe('Tuesday');
    expect(dayLabel(late, undefined, new Date('2026-12-26T15:00:00Z'))).toBe('Tue, Jan 5');
  });
  it('writes ranges once per half of the day', () => {
    expect(timeRange('2027-01-06T00:00:00Z', '2027-01-06T02:00:00Z')).toBe('7:00 to 9:00 PM');
    expect(timeRange('2027-01-05T16:00:00Z', '2027-01-05T18:00:00Z')).toBe('11:00 AM to 1:00 PM');
  });
  it('covers the right stretch for each filter', () => {
    const span = (when: 'today' | 'tomorrow' | 'weekend', now: string) => { const w = windowFor(when, new Date(now)); return [w.from.toISOString(), w.to.toISOString()]; };
    const tuesday = '2027-01-05T20:00:00.000Z';
    expect(span('today', tuesday)).toEqual([tuesday, '2027-01-06T05:00:00.000Z']);
    expect(span('tomorrow', tuesday)).toEqual(['2027-01-06T05:00:00.000Z', '2027-01-07T05:00:00.000Z']);
    expect(span('weekend', tuesday)).toEqual(['2027-01-09T05:00:00.000Z', '2027-01-11T05:00:00.000Z']);
    const sunday = '2027-01-10T20:00:00.000Z';
    expect(span('weekend', sunday)).toEqual([sunday, '2027-01-11T05:00:00.000Z']);
  });
});

describe('wording', () => {
  it('never calls an unknown price free', () => {
    expect([priceOf(null), priceOf(0), priceOf(1500), priceOf(550)]).toEqual(['Price not confirmed', 'Free', '$15', '$5.50']);
    expect(costOf(null)).not.toMatch(/free/i);
    expect(entryLine({ who: 'members', price_cents: null })).toBe('Members only, price not confirmed');
  });
  it('says ages and spots plainly', () => {
    expect([ages(18, null), ages(null, 12), ages(13, 17), ages(null, null)]).toEqual(['18+', 'Up to 12', 'Ages 13 to 17', null]);
    expect([spots(10, 10), spots(9, 10), spots(4, 10)]).toEqual(['Full', '1 spot left', '6 spots left']);
  });
  it('turns database keys into sentences, and never shows raw errors', () => {
    expect(words(new Error('too_far'))).toMatch(/500 feet/);
    expect(words(new Error('too_far_ahead'))).toMatch(/28 days/);
    expect(words(new Error('TypeError: Failed to fetch'))).toMatch(/connection/);
    expect(words(new Error('duplicate key value violates unique constraint "x"'))).toBe('That didn’t work. Try again in a moment.');
  });
});

describe('map pins', () => {
  const item = (o: Partial<Item>) => ({ id: 'x', venue_id: 'a', venue_name: 'A', town: 'Andover', latitude: 42.6, longitude: -71.1, state: 'planned', sport: 'basketball', starts_at: '2027-01-01T00:00:00Z', ...o }) as Item;
  it('shows one pin per place, with its surest state', () => {
    const pins = pinsFor([item({}), item({ state: 'live', sport: 'volleyball' }), item({ venue_id: 'b', state: 'scheduled' })], [], 12, false);
    expect(pins).toMatchObject([{ key: 'a', state: 'live', sport: 'volleyball', count: 2 }, { key: 'b', state: 'scheduled', count: 1 }]);
  });
  it('groups by town when zoomed out, counting games and not courts', () => {
    expect(pinsFor([item({}), item({ venue_id: 'b' }), item({ town: 'Lawrence' })], [], 8, true)).toMatchObject([{ type: 'town', label: 'Andover', count: 2 }, { label: 'Lawrence', count: 1 }]);
  });
  it('keeps the surest 40 pins', () => {
    const many = Array.from({ length: 60 }, (_, i) => item({ venue_id: `v${i}`, state: i === 59 ? 'live' : 'planned' }));
    const pins = pinsFor(many, [], 12, false);
    expect(pins).toHaveLength(40);
    expect(pins[0].key).toBe('v59');
  });
  it('shows empty courts only up close or when asked', () => {
    const court = { venue_id: 'c', name: 'C', town: 'Andover', latitude: 1, longitude: 1, sports: [] };
    expect([pinsFor([], [court], 12, false), pinsFor([], [court], 14, false), pinsFor([], [court], 12, true)].map((p) => p.length)).toEqual([0, 1, 1]);
    expect(pinsFor([item({ venue_id: 'c' })], [court], 14, true)).toHaveLength(1);
  });
  it('measures distance well enough to sort by', () => {
    expect(metersBetween({ latitude: 42.66, longitude: -71.14 }, { latitude: 42.67, longitude: -71.14 })).toBeCloseTo(1112, -1);
    const b = boundsAround(42.66, -71.14, 12);
    expect(metersBetween({ latitude: 42.66, longitude: b.west }, { latitude: 42.66, longitude: -71.14 }) / 1609).toBeCloseTo(12, 0);
  });
});
