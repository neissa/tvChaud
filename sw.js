// Hors ligne : app shell réseau-d'abord (les mises à jour arrivent), cache en secours ; affiches TMDB en cache.
const V = 'tvc-14';
const SHELL = ['./', 'index.html', 'app.js', 'db.js', 'tmdb.js', 'sync.js', 'filter.js', 'intel.js', 'util.js', 'llms.txt', 'confidentialite.html', 'conditions.html', 'icon-192.png', 'icon-512.png', 'icon-maskable-192.png', 'icon-maskable-512.png', 'manifest.webmanifest', 'icon.svg', 'qr.svg', 'tmdb-logo.svg'];

addEventListener('install', e => e.waitUntil(
  caches.open(V).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => skipWaiting())));

addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('tvc-') && k !== V).map(k => caches.delete(k))))
    .then(() => clients.claim())));

addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET') return;
  if (u.origin === location.origin) {
    // no-cache : revalide auprès du serveur (304 si inchangé) au lieu de garder une copie HTTP vieille de 10 min
    e.respondWith(fetch(r.url, { cache: 'no-cache' }).then(res => {
      const copy = res.clone();
      caches.open(V).then(c => c.put(r, copy));
      return res;
    }).catch(() => caches.match(r, { ignoreSearch: true })));
  } else if (u.host === 'image.tmdb.org') {
    e.respondWith(caches.match(r).then(m => m || fetch(r).then(res => {
      const copy = res.clone();
      caches.open('tvc-img').then(c => c.put(r, copy));
      return res;
    })));
  }
});
