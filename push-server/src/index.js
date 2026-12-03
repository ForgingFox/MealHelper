// Push-Server für MealHelper: speichert Erinnerungen und schickt sie zur fälligen Zeit.
// Gespeichert werden nur Push-Adresse, Zeitpunkt und ein allgemeiner Text, keine Gesundheitswerte.
import { newVapidKeys, sendPush, b64u } from './webpush.js';

const PUSH_HOSTS = ['push.apple.com', 'fcm.googleapis.com', 'push.services.mozilla.com', 'notify.windows.com'];
const MAX_REMINDERS = 200, MAX_AHEAD = 7 * 24 * 3600 * 1000, RETRY_FOR = 30 * 60 * 1000;

export function validSubscription(s) {
  try {
    const u = new URL(s.endpoint);
    if (u.protocol !== 'https:' || !PUSH_HOSTS.some(h => u.hostname === h || u.hostname.endsWith('.' + h))) return false;
    return b64u.dec(s.keys.p256dh).length === 65 && b64u.dec(s.keys.auth).length === 16;
  } catch { return false; }
}
const text = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;
async function keyFor(id, endpoint) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id + '|' + endpoint));
  return 'r:' + b64u.enc(h);
}

export class Scheduler {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; this.fetchFn = (...a) => fetch(...a); }

  async vapid() {
    let v = await this.ctx.storage.get('vapid');
    if (!v) { v = await newVapidKeys(); await this.ctx.storage.put('vapid', v); }
    return v;
  }
  subject() { return this.env.SUBJECT || 'https://forgingfox.github.io/MealHelper/'; }

  async fetch(request) {
    const url = new URL(request.url), json = (d, s = 200) => Response.json(d, { status: s });
    if (url.pathname === '/vapid') return json({ publicKey: (await this.vapid()).pub });
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Ungültige Anfrage' }, 400); }
    if (!b || !validSubscription(b.subscription)) return json({ error: 'Ungültiges Abo' }, 400);
    if (!text(b.id, 80)) return json({ error: 'Ungültige ID' }, 400);
    const key = await keyFor(b.id, b.subscription.endpoint);
    if (url.pathname === '/cancel') { await this.ctx.storage.delete(key); return json({ ok: true }); }
    if (url.pathname !== '/schedule') return json({ error: 'Unbekannt' }, 404);
    const now = Date.now();
    if (!Number.isFinite(b.at) || b.at > now + MAX_AHEAD) return json({ error: 'Ungültiger Zeitpunkt' }, 400);
    if (!text(b.title, 80) || !text(b.body, 160)) return json({ error: 'Ungültiger Text' }, 400);
    const all = await this.ctx.storage.list({ prefix: 'r:' });
    if (!all.has(key) && all.size >= MAX_REMINDERS) return json({ error: 'Zu viele Erinnerungen' }, 429);
    const at = Math.max(b.at, now);
    await this.ctx.storage.put(key, { at, due: at, title: b.title, body: b.body, sub: { endpoint: b.subscription.endpoint, keys: { p256dh: b.subscription.keys.p256dh, auth: b.subscription.keys.auth } } });
    await this.plan(at);
    return json({ ok: true, at });
  }

  async plan(at) {
    const cur = await this.ctx.storage.getAlarm();
    if (cur === null || cur === undefined || at < cur) await this.ctx.storage.setAlarm(at);
  }

  async alarm() {
    const now = Date.now(), vapid = await this.vapid();
    let next = null;
    for (const [key, r] of await this.ctx.storage.list({ prefix: 'r:' })) {
      if (r.at > now) { next = next === null ? r.at : Math.min(next, r.at); continue; }
      let status = 0;
      try { status = (await sendPush(r.sub, { title: r.title, body: r.body }, vapid, this.subject(), this.fetchFn)).status; } catch { status = 0; }
      const retry = (status === 0 || status === 429 || status >= 500) && now - r.due < RETRY_FOR;
      if (retry) { r.at = now + 60000; await this.ctx.storage.put(key, r); next = next === null ? r.at : Math.min(next, r.at); }
      else await this.ctx.storage.delete(key);
    }
    if (next !== null) await this.ctx.storage.setAlarm(next);
  }
}

function cors(env, req) {
  const origin = req.headers.get('Origin');
  const allowed = (env.ALLOWED_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
  return { 'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0] || '', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' };
}

export default {
  async fetch(request, env) {
    const h = cors(env, request), url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const ok = (url.pathname === '/vapid' && request.method === 'GET') || (['/schedule', '/cancel'].includes(url.pathname) && request.method === 'POST');
    if (!ok) return new Response('MealHelper Push-Server', { status: url.pathname === '/' ? 200 : 404, headers: h });
    const stub = env.SCHEDULER.get(env.SCHEDULER.idFromName('main'));
    const res = await stub.fetch(request);
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(h)) out.headers.set(k, v);
    return out;
  }
};
