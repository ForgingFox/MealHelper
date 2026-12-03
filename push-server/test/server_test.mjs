// Tests ohne Cloudflare: Node 18+ (WebCrypto, fetch, Response)
import assert from 'node:assert/strict';
import { encrypt, b64u, vapidHeader, newVapidKeys } from '../src/webpush.js';
import worker, { Scheduler, validSubscription } from '../src/index.js';
const subtle = crypto.subtle;

// 1) Verschlüsselung gegen das Beispiel aus RFC 8291, Anhang A
const as = { d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', pub: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8' };
const pubRaw = b64u.dec(as.pub);
const jwk = { kty: 'EC', crv: 'P-256', d: as.d, x: b64u.enc(pubRaw.slice(1, 33)), y: b64u.enc(pubRaw.slice(33, 65)), ext: true };
const serverKeys = { privateKey: await subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']), publicKey: await subtle.importKey('raw', pubRaw, { name: 'ECDH', namedCurve: 'P-256' }, true, []) };
const out = await encrypt('When I grow up, I want to be a watermelon', 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg', { salt: b64u.dec('DGv6ra1nlYgDCS1FRnbzlw'), serverKeys });
assert.equal(b64u.enc(out), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');

// 2) VAPID-Signatur ist gültig
const v = await newVapidKeys();
const hdr = await vapidHeader('https://web.push.apple.com/abc', v, 'https://example.org/');
const [, jwt, k] = hdr.match(/^vapid t=([^,]+), k=(.+)$/); const [h, p, s] = jwt.split('.');
assert.equal(k, v.pub); assert.equal(JSON.parse(atob(p.replace(/-/g, '+').replace(/_/g, '/'))).aud, 'https://web.push.apple.com');
const pk = await subtle.importKey('raw', b64u.dec(v.pub), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
assert.ok(await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pk, b64u.dec(s), new TextEncoder().encode(`${h}.${p}`)));

// 3) Scheduler mit nachgebautem Speicher
const ua = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const sub = { endpoint: 'https://web.push.apple.com/QXYZ', keys: { p256dh: b64u.enc(await subtle.exportKey('raw', ua.publicKey)), auth: b64u.enc(crypto.getRandomValues(new Uint8Array(16))) } };
assert.ok(validSubscription(sub)); assert.ok(!validSubscription({ ...sub, endpoint: 'https://evil.example/x' })); assert.ok(!validSubscription({ ...sub, endpoint: 'http://web.push.apple.com/x' }));
class Store { m = new Map(); alarm = null;
  async get(k) { return structuredClone(this.m.get(k)); } async put(k, v) { this.m.set(k, structuredClone(v)); } async delete(k) { this.m.delete(k); }
  async list({ prefix }) { return new Map([...this.m].filter(([k]) => k.startsWith(prefix)).sort().map(([k, v]) => [k, structuredClone(v)])); }
  async getAlarm() { return this.alarm; } async setAlarm(t) { this.alarm = t; } }
const store = new Store(), sched = new Scheduler({ storage: store }, {});
const sent = []; let reply = 201;
sched.fetchFn = async (url, init) => { sent.push({ url, init }); return new Response(null, { status: reply }); };
const req = (path, body) => new Request('https://x.workers.dev' + path, body ? { method: 'POST', body: JSON.stringify(body) } : {});
const pubKey = (await (await sched.fetch(req('/vapid'))).json()).publicKey;
assert.equal(pubKey, (await (await sched.fetch(req('/vapid'))).json()).publicKey, 'Schlüssel bleibt gleich');
const now = Date.now();
assert.equal((await sched.fetch(req('/schedule', { subscription: sub, id: 'nach:m1', at: now + 3600000, title: 'Zeit für den 2-h-Wert', body: 'Bitte eintragen' }))).status, 200);
assert.equal((await sched.fetch(req('/schedule', { subscription: sub, id: 'bolus:m1', at: now - 1000, title: 'Bolus noch eintragen?', body: 'Bitte eintragen' }))).status, 200);
assert.ok(store.alarm <= now + 50, 'Wecker auf die früheste Erinnerung');
assert.equal((await sched.fetch(req('/schedule', { subscription: { ...sub, endpoint: 'https://evil.example/x' }, id: 'a', at: now, title: 't', body: 'b' }))).status, 400);
assert.equal((await sched.fetch(req('/schedule', { subscription: sub, id: 'a', at: now + 30 * 86400000, title: 't', body: 'b' }))).status, 400);
await sched.alarm();
assert.equal(sent.length, 1); assert.equal(sent[0].url, sub.endpoint); assert.equal(sent[0].init.headers['Content-Encoding'], 'aes128gcm');
assert.equal((await store.list({ prefix: 'r:' })).size, 1, 'gesendete Erinnerung gelöscht');
assert.ok(store.alarm > now + 3500000, 'Wecker auf die nächste Erinnerung');
// Abbrechen
assert.equal((await sched.fetch(req('/cancel', { subscription: sub, id: 'nach:m1' }))).status, 200);
assert.equal((await store.list({ prefix: 'r:' })).size, 0);
// Vorübergehender Fehler: erneut versuchen; abgelaufenes Abo (410): löschen
reply = 503; await sched.fetch(req('/schedule', { subscription: sub, id: 'x', at: now, title: 't', body: 'b' })); await sched.alarm();
assert.equal((await store.list({ prefix: 'r:' })).size, 1, 'bleibt für neuen Versuch');
reply = 410; const [[k1, r1]] = [...await store.list({ prefix: 'r:' })]; r1.at = Date.now() - 1; await store.put(k1, r1); await sched.alarm();
assert.equal((await store.list({ prefix: 'r:' })).size, 0, 'abgelaufenes Abo entfernt');

// 4) Weiterleitung und CORS im Worker
const env = { ALLOWED_ORIGIN: 'https://forgingfox.github.io', SCHEDULER: { idFromName: () => 'id', get: () => ({ fetch: r => sched.fetch(r) }) } };
let r = await worker.fetch(new Request('https://x.workers.dev/vapid', { headers: { Origin: 'https://forgingfox.github.io' } }), env);
assert.equal(r.status, 200); assert.equal(r.headers.get('Access-Control-Allow-Origin'), 'https://forgingfox.github.io');
r = await worker.fetch(new Request('https://x.workers.dev/schedule', { method: 'OPTIONS' }), env); assert.equal(r.status, 204);
r = await worker.fetch(new Request('https://x.workers.dev/geheim'), env); assert.equal(r.status, 404);
console.log('SERVER OK');
