// A stand-in for Supabase, for working on the app with nothing online.
//   npm run local        starts the database with made-up demo data
//   npm run web:local    opens the app against it
// Any email works, and the sign-in code is always 123456.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createHash } from 'node:crypto';
import { startDatabase, type TestDb } from '../db/helpers';
import { seedDemo } from './demo';

export const CODE = '123456';
type Json = Record<string, any>;

const idFor = (email: string) => {
  const h = createHash('sha256').update(email.toLowerCase()).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const encode = (o: Json) => Buffer.from(JSON.stringify(o)).toString('base64url');

function session(email: string) {
  const user = { id: idFor(email), email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
  const exp = Math.floor(Date.now() / 1000) + 86400;
  return { access_token: `${encode({ alg: 'none' })}.${encode({ sub: user.id, email, role: 'authenticated', exp })}.x`, refresh_token: email, token_type: 'bearer', expires_in: 86400, expires_at: exp, user };
}

function caller(req: IncomingMessage): Json | null {
  try {
    const claims = JSON.parse(Buffer.from((req.headers.authorization ?? '').split('.')[1], 'base64url').toString());
    return claims.sub ? claims : null;
  } catch { return null; }
}

async function callFunction(db: TestDb, name: string, args: Json, who: Json | null) {
  const [fn] = await db.sql(
    `select p.proretset, p.prorettype::regtype::text as returns, p.proargnames as names, p.proargtypes::regtype[]::text[] as types
     from pg_proc p where p.proname = $1 and p.pronamespace = 'public'::regnamespace`, [name]);
  if (!fn) return { status: 404, body: { message: `No function called ${name}` } };
  const given = Object.keys(args);
  const list = given.map((key, i) => `${key} => $${i + 1}::${fn.types[fn.names.indexOf(key)]}`).join(', ');
  const values = given.map((key) => (fn.types[fn.names.indexOf(key)] === 'jsonb' ? JSON.stringify(args[key]) : args[key]));
  try {
    // The database writes the JSON itself, like Supabase, so dates and numbers look the same.
    const result = await db.pg.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(who ? { sub: who.sub } : {})]);
      await tx.exec(`set local role ${who ? 'authenticated' : 'anon'}`);
      const { rows } = await tx.query<Json>(fn.proretset
        ? `select coalesce(jsonb_agg(to_jsonb(t)), '[]') as result from public.${name}(${list}) t`
        : fn.returns === 'void' ? `select null as result from (select public.${name}(${list})) t` : `select to_jsonb(public.${name}(${list})) as result`, values);
      return rows[0].result;
    });
    return { status: 200, body: result };
  } catch (error) {
    return { status: 400, body: { code: 'P0001', message: (error as Error).message } };
  }
}

export async function startServer(port: number, seed = true) {
  const db = await startDatabase();
  if (seed) await seedDemo(db, idFor);
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://local');
    const reply = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' });
      res.end(body === undefined ? '' : JSON.stringify(body));
    };
    if (req.method === 'OPTIONS') return reply(204, undefined);
    let text = '';
    for await (const chunk of req) text += chunk;
    const body: Json = text ? JSON.parse(text) : {};
    const path = url.pathname;
    if (path.startsWith('/rest/v1/rpc/')) {
      const result = await callFunction(db, path.slice('/rest/v1/rpc/'.length), body, caller(req));
      return reply(result.status, result.body);
    }
    if (path === '/auth/v1/otp') return reply(200, {});
    if (path === '/auth/v1/verify' || path === '/auth/v1/token') {
      const email = body.email ?? body.refresh_token;
      if (path.endsWith('verify') && body.token !== CODE) return reply(403, { code: 'otp_expired', message: 'Token has expired or is invalid' });
      await db.sql(`insert into auth.users (id, email) values ($1, $2) on conflict do nothing`, [idFor(email), email]);
      return reply(200, session(email));
    }
    if (path === '/auth/v1/user') { const who = caller(req); return who ? reply(200, session(who.email).user) : reply(401, { message: 'Not signed in' }); }
    if (path === '/auth/v1/logout') return reply(204, undefined);
    return reply(404, { message: 'Not found' });
  });
  await new Promise<void>((done) => server.listen(port, done));
  return { db, close: async () => { server.close(); await db.close(); } };
}

if (process.argv[1]?.endsWith('server.ts')) {
  const port = Number(process.env.PORT ?? 54321);
  startServer(port).then(() => console.log(`Local Pick-Up database on http://localhost:${port}. Sign in with any email and the code ${CODE}. admin@demo.test is an admin.`));
}
