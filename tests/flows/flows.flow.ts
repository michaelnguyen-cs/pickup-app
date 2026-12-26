// The main things people do, in a real browser, against the real database rules.
//   npm run test:flows     needs Google Chrome
import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CODE, startServer } from '../local/server';

const WEB = join(__dirname, '..', '..', 'dist-local');
const PORT = 8199;
const AT_NORTH_GYM = { latitude: 42.668, longitude: -71.146 };
const AT_MILL_PARK = { latitude: 42.655, longitude: -71.138 };
let backend: Awaited<ReturnType<typeof startServer>>;
let site: Server;
let browser: Browser;
const problems: string[] = [];

beforeAll(async () => {
  backend = await startServer(54321);
  const types: Record<string, string> = { js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', ttf: 'font/ttf', png: 'image/png' };
  site = createServer((req, res) => {
    const file = join(WEB, decodeURIComponent(new URL(req.url!, 'http://x').pathname));
    const found = existsSync(file) && !file.endsWith('/') ? file : join(WEB, 'index.html');
    res.writeHead(200, { 'content-type': types[found.split('.').pop()!] ?? 'text/html' });
    res.end(readFileSync(found));
  }).listen(PORT);
  browser = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=swiftshader'] });
});
afterAll(async () => { await browser?.close(); site?.close(); await backend?.close(); });

/** A person with their own phone. */
class Phone {
  constructor(readonly page: Page, readonly context: BrowserContext) {}
  static async open(where = AT_NORTH_GYM): Promise<Phone> {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, geolocation: where, permissions: ['geolocation', 'clipboard-read', 'clipboard-write'], timezoneId: 'America/Los_Angeles' });
    await context.route(/openfreemap/, (r) => r.fulfill({ json: { version: 8, sources: {}, layers: [] } }));
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    page.on('pageerror', (e) => problems.push(e.message));
    return new Phone(page, context);
  }
  go(path: string) { return this.page.goto(`http://localhost:${PORT}${path}`); }
  tap(name: string | RegExp) { return this.page.getByRole('button', { name, exact: typeof name === 'string' }).last().click(); }
  fill(label: string, value: string) { return this.page.getByRole('textbox', { name: label, exact: true }).fill(value); }
  flip(name: string | RegExp) { return this.page.getByRole('switch', { name }).click(); }
  sees(text: string | RegExp) { return this.page.getByText(text).last().waitFor({ state: 'visible' }); }
  async gone(text: string | RegExp) { await expect.poll(() => this.page.getByText(text).filter({ visible: true }).count(), { timeout: 10_000 }).toBe(0); }
  /** Fills in the sign-in screen that is already open. */
  async signIn(email: string, name?: string) {
    await this.fill('Email', email);
    await this.tap('Email me a code');
    await this.fill('Code', CODE);
    await this.tap('Sign in');
    if (name) { await this.fill('First name', name); await this.flip(/18 or over/); await this.tap('Continue'); }
  }
  async start(email: string, name?: string) { await this.go('/you'); await this.tap('Sign in'); await this.signIn(email, name); await this.sees('Your details'); }
}
const gameId = (phone: Phone) => { const id = phone.page.url().match(/game\/([0-9a-f-]{36})/)?.[1]; expect(id).toBeTruthy(); return id!; };

async function hostAt(phone: Phone, place: string, day = 'Tomorrow', more?: () => Promise<unknown>): Promise<string> {
  await phone.go('/host');
  await phone.fill('Search by name or town', place);
  await expect.poll(() => phone.page.getByRole('button', { name: 'Pick', exact: true }).count()).toBe(1);
  await phone.tap('Pick');
  await phone.page.getByRole('radio', { name: day, exact: true }).click();
  await more?.();
  await phone.flip(/allowed to use this court/);
  await phone.tap(/^Post /);
  await phone.page.waitForURL(/game\//);
  return gameId(phone);
}

describe('looking around', () => {
  it('goes from first open to a gym’s entry rules without an account', async () => {
    const p = await Phone.open();
    await p.go('/');
    await p.page.getByRole('checkbox', { name: 'Basketball' }).click();
    await p.tap('Use my location');
    await p.tap(/Open basketball.*Demo North Gym/);
    await p.sees('Members or day pass');
    await p.sees('$15. Day pass at the front desk');
    await p.sees(/usual schedule may not apply|Checked against/);
    expect(await p.page.getByText('Sign in').filter({ visible: true }).count()).toBe(0);
  });

  it('opens a shared link straight to the game, and shows Massachusetts time on a phone set to California', async () => {
    const [game] = await backend.db.sql(`select id, to_char(starts_at at time zone 'America/New_York', 'FMHH12:MI') as at from public.games where status = 'confirmed' limit 1`);
    const p = await Phone.open();
    await p.go(`/game/${game.id}`);
    await p.sees('7 of 10 in');
    await p.sees(new RegExp(`, ${game.at} (to|AM|PM)`));
    await p.sees('Only people in the game can see who’s playing.');
  });

  it('shows the last list when there is no signal', async () => {
    const p = await Phone.open();
    await p.go('/');
    await p.tap('Use my location');
    await p.sees('Demo Mill Park, 1.0 mi');
    await p.context.route(/rest\/v1/, (r) => r.abort());
    await p.go('/');
    await p.sees(/No connection. This list was saved today/);
    await p.sees('Demo Mill Park, 1.0 mi');
  });
});

describe('playing together', () => {
  it('joins from a link, signing in on the way, and two phones agree on the headcount', async () => {
    const [host, guest] = [await Phone.open(), await Phone.open()];
    await host.start('hana@flow.test', 'Hana');
    const id = await hostAt(host, 'Demo School');
    await host.sees('1 of 10 in');

    await guest.go(`/game/${id}`);
    await guest.sees('1 of 10 in');
    await guest.tap('I’m in');
    await guest.sees('Sign in to join this game');
    await guest.signIn('gus@flow.test', 'Gus');
    await guest.sees('2 of 10 in');
    await guest.sees('Hana, host');
    await host.go(`/game/${id}`);
    await host.sees('2 of 10 in');
    await host.sees('Gus');

    // Each person's list holds the right games, and coming back never repeats setup.
    await guest.go('/my-games');
    await guest.sees(/You’re in\. 2 of 10 in/);
    await host.go('/my-games');
    await host.sees(/You’re hosting\. 2 of 10 in/);
    await guest.go('/you');
    await guest.tap('Sign out');
    await guest.tap('Sign in');
    await guest.signIn('gus@flow.test');
    await guest.sees('Your details');
    expect(await guest.page.getByRole('textbox', { name: 'First name' }).last().inputValue()).toBe('Gus');

    await host.go(`/game/${id}`);
    await host.fill('Reason, if you call it off', 'Wet court');
    await host.tap('Call off this game');
    await host.tap('Call it off');
    await host.sees('This game is off. Wet court');
    await guest.go('/my-games');
    await guest.sees('Game called off');
  });

  it('hosts a weekly run where joining one week leaves the next alone', async () => {
    const [host, guest] = [await Phone.open(), await Phone.open()];
    await host.start('wes@flow.test', 'Wes');
    const id = await hostAt(host, 'Demo Lake', 'Tomorrow', async () => { await host.page.getByRole('radio', { name: 'Pickleball' }).click(); await host.fill('Cost per player', '5'); await host.flip(/Repeat every week/); });
    await host.sees('$5 each');
    await host.sees('Other weeks');
    await guest.start('gia@flow.test', 'Gia');
    await guest.go(`/game/${id}`);
    await guest.tap('I’m in');
    await guest.sees('2 of 8 in');
    const weeks = await guest.page.getByRole('button', { name: /at 7:00 PM, 1 in$/ }).count();
    expect(weeks).toBeGreaterThanOrEqual(3);
  });

  it('puts the next person on the waitlist and moves them in when a spot opens', async () => {
    const [full] = await backend.db.sql(`select id from public.games where player_limit = 12 and players_in = 12`);
    const [waiter, leaver] = [await Phone.open(), await Phone.open()];
    await waiter.start('wade@flow.test', 'Wade');
    await waiter.go(`/game/${full.id}`);
    await waiter.tap('Join the waitlist');
    await waiter.sees(/number 1 on the waitlist/);
    await leaver.start('dana@demo.test');
    await leaver.go(`/game/${full.id}`);
    await leaver.tap('I can’t make it');
    await leaver.tap('Leave');
    await leaver.tap('Join the waitlist');
    await leaver.sees(/number 1 on the waitlist/);
    await waiter.go(`/game/${full.id}`);
    await waiter.sees('Wade (you)');
    await waiter.go('/my-games');
    await waiter.sees('You’re in');
  });

  it('turns a game live when a second person checks in, and refuses someone far away', async () => {
    const [game] = await backend.db.sql(`select g.id from public.games g join public.venues v on v.id = g.venue_id where v.name = 'Demo Mill Park' and g.status = 'confirmed'`);
    await backend.db.sql(`update public.games set starts_at = now() - interval '5 minutes' where id = $1`, [game.id]);
    const [ana, ben, far] = [await Phone.open(AT_MILL_PARK), await Phone.open(AT_MILL_PARK), await Phone.open(AT_NORTH_GYM)];
    for (const [phone, name] of [[ana, 'Ana'], [ben, 'Ben'], [far, 'Fay']] as const) { await phone.start(`${name.toLowerCase()}@flow.test`, name); await phone.go(`/game/${game.id}`); }
    await far.tap('I’m here');
    await far.sees(/within about 500 feet/);
    await ana.tap('I’m here');
    await ana.sees(/One more makes it Live/);
    await ben.tap('I’m here');
    await ben.sees('Live, 2 here');
  });
});

describe('staying safe', () => {
  it('sends a report to the admin, hides the pair from each other, and suspension clears the games', async () => {
    const [bad, player, admin] = [await Phone.open(), await Phone.open(), await Phone.open()];
    await bad.start('bo@flow.test', 'Bo');
    const id = await hostAt(bad, 'Demo School', 'Tomorrow');
    await player.start('pam@flow.test', 'Pam');
    await player.go(`/game/${id}`);
    await player.tap('Report this game');
    await player.page.getByRole('radio', { name: 'Unsafe behavior' }).click();
    await player.fill('Anything else we should know?', 'Threatened people');
    await player.flip('Block the host');
    await player.tap('Send report');
    await player.sees('Report sent');
    await player.go(`/game/${id}`);
    await player.sees('Not found');

    await admin.start('admin@demo.test');
    await admin.go('/admin');
    await admin.sees('Unsafe behavior: Bo');
    await admin.sees('“Threatened people”');
    await admin.tap('Suspend');
    await admin.tap('Suspend');
    await admin.sees('Reports (0)');
    await bad.go(`/game/${id}`);
    await bad.sees(/This game is off/);
  });

  it('keeps the admin page closed to everyone else', async () => {
    const p = await Phone.open();
    await p.go('/admin');
    await p.sees(/That didn’t work|Only admins/);
    await p.start('nosy@flow.test', 'Nosy');
    await p.go('/admin');
    await p.sees('Only admins can do that.');
  });

  it('deletes an account for good', async () => {
    const p = await Phone.open();
    await p.start('del@flow.test', 'Del');
    await p.tap('Delete account');
    await p.tap('Delete it');
    await p.sees('You can look around without an account. Sign in to join, host or follow.');
    expect(await backend.db.sql(`select id from auth.users where email = 'del@flow.test'`)).toEqual([]);
  });
});

describe('keeping schedules right', () => {
  it('lets an admin add a gym and publish its schedule, and players see it and can correct it', async () => {
    const [admin, player] = [await Phone.open(), await Phone.open()];
    await admin.start('admin@demo.test');
    await admin.go('/admin');
    await admin.tap('Add a place');
    await admin.fill('Name', 'Flow Y');
    await admin.fill('Town', 'Andover');
    await admin.fill('Map position', '42.66, -71.14');
    await admin.page.getByRole('radio', { name: 'Open to anyone' }).click();
    await admin.tap('Save place');
    await admin.tap('Enter the schedule');
    await admin.fill('Schedule page', 'https://flow-y.example/gym');
    await admin.page.getByRole('checkbox', { name: 'Volleyball' }).last().waitFor();
    await admin.page.getByRole('radio', { name: 'Volleyball' }).click();
    await admin.fill('Starts', '7pm');
    await admin.sees(/times like 19:00/);
    await admin.fill('Starts', '19:00');
    await admin.tap('Save draft');
    await admin.sees(/^Draft, /);

    await player.go('/');
    await player.tap('Use my location');
    await player.page.getByRole('radio', { name: 'Next 7 days' }).click();
    await player.sees('Demo Rec Center, 1.9 mi');
    expect(await player.page.getByText(/Flow Y/).count()).toBe(0);
    await admin.tap('Publish');
    await admin.sees(/^Published, /);
    await player.go('/');
    await player.page.getByRole('radio', { name: 'Next 7 days' }).click();
    const row = player.page.getByRole('button', { name: /Open volleyball.*Flow Y/ });
    await expect.poll(async () => { await player.page.mouse.move(195, 700); await player.page.mouse.wheel(0, 300); return row.count(); }, { timeout: 15_000 }).toBeGreaterThan(0);
    await row.first().click();
    await player.sees('Open to anyone');
    await player.sees('Price not confirmed');
    await player.tap('It’s closed, or something’s wrong');
    await player.page.getByRole('radio', { name: 'It’s closed that day' }).click();
    await player.tap('Send');
    await player.signIn('cora@flow.test', 'Cora');
    await player.sees('Thanks');
    await admin.go('/admin');
    await admin.sees('It’s closed: Flow Y');
  });
});

it('raised no errors in the browser along the way', () => { expect(problems).toEqual([]); });
