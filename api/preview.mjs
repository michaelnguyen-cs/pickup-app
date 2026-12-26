// Group chats read this page to draw the link preview. People get the normal app.
const escape = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export async function describe(id, get = fetch) {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL, key = process.env.EXPO_PUBLIC_SUPABASE_KEY;
  if (!/^[0-9a-f-]{36}$/i.test(id ?? '')) return null;
  const res = await get(`${url}/rest/v1/rpc/game_page`, { method: 'POST', headers: { apikey: key, 'content-type': 'application/json' }, body: JSON.stringify({ p_game_id: id }) });
  const g = res.ok ? await res.json() : null;
  if (!g) return null;
  const part = (options) => new Intl.DateTimeFormat('en-US', { timeZone: g.time_zone, ...options }).format(new Date(g.starts_at)).replace(/\u202f/g, ' ');
  const when = `${part({ weekday: 'long', month: 'short', day: 'numeric' })} at ${part({ hour: 'numeric', minute: '2-digit' })}`;
  const left = g.player_limit - g.players_in;
  return {
    title: `${g.sport[0].toUpperCase()}${g.sport.slice(1)} at ${g.venue_name}`,
    text: g.status === 'cancelled' ? `Called off. Was ${when}.` : `${when}. ${g.players_in} in, ${left < 1 ? 'waitlist open' : left === 1 ? '1 spot left' : `${left} spots left`}.`,
  };
}
export function addPreview(html, preview) {
  if (!preview) return html;
  const tags = `<title>${escape(preview.title)}</title><meta property="og:title" content="${escape(preview.title)}"><meta property="og:description" content="${escape(preview.text)}"><meta name="description" content="${escape(preview.text)}">`;
  return html.replace(/<title>[^<]*<\/title>/, '').replace(/<meta (property="og:(title|description)"|name="description")[^>]*>/g, '').replace('</head>', () => `${tags}</head>`);
}
export default async function handler(req, res) {
  const page = await fetch(`https://${process.env.VERCEL_URL ?? req.headers.host}/index.html`).then((r) => r.text());
  const preview = await describe(req.query.id).catch(() => null);
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.setHeader('cache-control', 'public, s-maxage=60');
  res.status(200).send(addPreview(page, preview));
}
