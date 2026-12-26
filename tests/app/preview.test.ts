import { describe, expect, it } from 'vitest';
import { addPreview, describe as describeGame } from '../../api/preview.mjs';

const id = '6f1c0f0e-0000-4000-8000-000000000000';
const game = { sport: 'volleyball', venue_name: 'Lake <Courts>', starts_at: '2027-01-06T00:00:00Z', time_zone: 'America/New_York', player_limit: 12, players_in: 11, status: 'planned' };
const answer = (body: unknown) => (async () => ({ ok: true, json: async () => body })) as unknown as typeof fetch;

describe('the link preview in a group chat', () => {
  it('shows the game, the local time and the spots left', async () => {
    expect(await describeGame(id, answer(game))).toEqual({ title: 'Volleyball at Lake <Courts>', text: 'Tuesday, Jan 5 at 7:00 PM. 11 in, 1 spot left.' });
    expect((await describeGame(id, answer({ ...game, status: 'cancelled' })))?.text).toMatch(/^Called off/);
  });
  it('escapes names, and falls back to the normal page', async () => {
    const page = '<head><title>Pick-Up</title><meta name="description" content="x"></head>';
    const html = addPreview(page, { title: '<script>$&', text: '"hi"' });
    expect(html).toContain('<title>&lt;script&gt;$&amp;</title>');
    expect(html).not.toContain('<script>');
    expect(html.match(/name="description"/g)).toHaveLength(1);
    expect(addPreview(page, await describeGame('nope', answer(game)))).toBe(page);
    expect(await describeGame(id, answer(null))).toBeNull();
  });
});
