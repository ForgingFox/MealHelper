// Netz zuerst (Updates kommen sofort an), ohne Netz aus dem Zwischenspeicher.
const CACHE = 'mahlzeiten-v11';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'logic.js', 'db.js', 'charts.js', 'push.js', 'report.js', 'report-pdf.js', 'pdfdoc.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});

// Erinnerungen vom Push-Server anzeigen
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { /* leer */ }
  e.waitUntil(self.registration.showNotification(d.title || 'MealHelper', { body: d.body || '', icon: 'icon-180.png', badge: 'icon-180.png', data: { url: './#heute' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const c = list.find(x => 'focus' in x); if (c) { c.navigate?.(e.notification.data.url); return c.focus(); }
    return self.clients.openWindow(e.notification.data.url);
  }));
});
