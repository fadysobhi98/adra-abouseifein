const CACHE = 'kanessa-v10';
const CORE = ['./', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'data/index.json', 'icons/icon-192.png', 'icons/icon-512.png','data/agpeya/01.json','data/agpeya/03.json','data/agpeya/06.json','data/agpeya/09.json','data/agpeya/11.json','data/agpeya/12.json','data/agpeya/00.json','data/agpeya/13.json','data/prayers/other.json'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin === location.origin) {
    // cache-first for app shell + bible data
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return res;
    })));
  } else {
    // network-first for external (fonts, supabase)
    e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
  }
});
