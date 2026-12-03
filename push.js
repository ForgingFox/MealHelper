// Push-Erinnerungen über den eigenen Server (push-server/). Fehler werden still ignoriert:
// Erinnerungen sind eine Hilfe, das Erfassen darf nie daran scheitern.
const LS = 'pushSubscription';
let cfg;
export async function server() {
  if (cfg !== undefined) return cfg;
  try { const r = await fetch('push-config.json', { cache: 'no-cache' }); cfg = r.ok ? (await r.json()).pushServer || null : null; } catch { cfg = null; }
  return cfg;
}
export const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const stored = () => { try { return JSON.parse(localStorage.getItem(LS)); } catch { return null; } };
export const active = () => supported() && Notification.permission === 'granted' && !!stored();
const key = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));

async function call(path, body) {
  const base = await server();
  if (!base) throw new Error('Kein Push-Server eingerichtet');
  const r = await fetch(base.replace(/\/$/, '') + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (!r.ok) throw new Error('Server antwortet mit ' + r.status);
  return r.json();
}

export async function enable() {
  const perm = await Notification.requestPermission(); // muss direkt auf den Tipp folgen
  if (perm !== 'granted') throw new Error('Mitteilungen wurden nicht erlaubt. Das lässt sich in den iPhone-Einstellungen unter Mitteilungen ändern.');
  const { publicKey } = await call('/vapid');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && sub.options?.applicationServerKey && btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey))) !== btoa(String.fromCharCode(...key(publicKey)))) { await sub.unsubscribe(); sub = null; }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(publicKey) });
  localStorage.setItem(LS, JSON.stringify(sub));
}
export async function disable() {
  try { const reg = await navigator.serviceWorker.ready; await (await reg.pushManager.getSubscription())?.unsubscribe(); } catch { /* egal */ }
  localStorage.removeItem(LS);
}
export function schedule(id, at, title, body) {
  const subscription = stored();
  if (!subscription || !active()) return Promise.resolve(false);
  return call('/schedule', { subscription, id, at: Math.round(at), title, body }).then(() => true, () => false);
}
export function cancel(id) {
  const subscription = stored();
  if (!subscription) return Promise.resolve(false);
  return call('/cancel', { subscription, id }).then(() => true, () => false);
}

// Feste Texte ohne Gesundheitsdaten: der Server erfährt nur Zeitpunkt und diesen Text
export const BOLUS_AFTER = 20, CHECK_AFTER = 120;
export function planMeal(meal) {
  const t = new Date(meal.time).getTime(), now = Date.now();
  if (!meal.bolusTime && meal.bolusPending) schedule(`bolus:${meal.id}`, now + BOLUS_AFTER * 60000, 'Bolus noch eintragen?', 'Bei deiner letzten Mahlzeit fehlt noch der Bolus-Zeitpunkt.');
  else cancel(`bolus:${meal.id}`);
  if (t + CHECK_AFTER * 60000 > now) schedule(`nach:${meal.id}`, t + CHECK_AFTER * 60000, 'Zeit für den 2-h-Wert', 'Trag deinen Zuckerwert ein, damit die Mahlzeit auswertbar wird.');
}
export function forgetMeal(id) { cancel(`bolus:${id}`); cancel(`nach:${id}`); }
