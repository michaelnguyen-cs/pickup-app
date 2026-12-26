// Sends waiting alerts to phones. A database timer calls it every minute.
import { createClient } from 'npm:@supabase/supabase-js@2';

Deno.serve(async (req) => {
  const key = Deno.env.get('CRON_KEY');
  if (!key || req.headers.get('x-cron-key') !== key) return new Response('Not allowed', { status: 401 });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: alerts, error } = await db.rpc('take_alerts', { p_limit: 100 });
  if (error) return new Response(error.message, { status: 500 });
  if (!alerts.length) return Response.json({ sent: 0 });

  const messages = alerts.map((a: { token: string; title: string; body: string; game_id: string | null }) =>
    ({ to: a.token, title: a.title, body: a.body, channelId: 'games', data: { gameId: a.game_id } }));
  const gone: string[] = [];
  let sent = 0;
  for (let i = 0; i < messages.length; i += 100) { // the most Expo takes at once
    const batch = messages.slice(i, i + 100);
    const res = await fetch(Deno.env.get('PUSH_URL') ?? 'https://exp.host/--/api/v2/push/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(batch) });
    if (!res.ok) { console.error('Expo said', res.status, await res.text()); continue; }
    const { data } = await res.json();
    data.forEach((ticket: { status: string; details?: { error?: string } }, n: number) => {
      if (ticket.status === 'ok') sent++;
      else if (ticket.details?.error === 'DeviceNotRegistered') gone.push(batch[n].to);
      else console.error('Not sent:', ticket);
    });
  }
  if (gone.length) await db.rpc('drop_push_tokens', { p_tokens: gone });
  return Response.json({ sent });
});
