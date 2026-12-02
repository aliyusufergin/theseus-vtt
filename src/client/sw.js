// Service worker: makes the table installable as an app, and explains when the table cannot be reached.
// It never caches the table itself (code, state or images): those always come from the table.
const OFFLINE = '/offline.html', CACHE = 'theseus-offline-1';
self.addEventListener('install', e => {
  // Only page loads need this worker: map tiles, images and code go straight to the network, so the
  // worker adds no delay to them (Chrome's static routing; elsewhere they pass through untouched).
  try { e.addRoutes?.([{ condition: { requestMode: 'navigate' }, source: 'fetch-event' }, { condition: { urlPattern: new URLPattern({ pathname: '/*' }) }, source: 'network' }]); } catch {}
  e.waitUntil(caches.open(CACHE).then(c => c.add(OFFLINE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return;
  // Unreachable, or an error page from in between (an old tunnel address answers with Cloudflare's 5xx).
  e.respondWith(fetch(e.request).then(r => (r.status >= 500 ? caches.match(OFFLINE).then(o => o ?? r) : r), () => caches.match(OFFLINE)));
});
