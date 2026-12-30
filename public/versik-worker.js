const CACHE = 'versik-shell-v1';
const SHELL = '/index.html';
const appRoutes = new Set(['/', '/verze', '/procvicovani', '/statistiky', '/profil']);

async function preserveShell(response) {
  if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return;
  const html = await response.clone().text();
  const assets = [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"?#]+)"/g)].map(match => match[1]))];
  if (!assets.length) return;
  const cache = await caches.open(CACHE);
  const missing = (await Promise.all(assets.map(async asset => (await cache.match(asset)) ? null : asset))).filter(Boolean);
  if (missing.length) await cache.addAll(missing);
  await cache.put(SHELL, response);
}

self.addEventListener('install', event => {
  event.waitUntil(fetch('/', { cache: 'reload' }).then(preserveShell).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => { event.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', event => {
  const {request} = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate' && appRoutes.has(url.pathname) && !url.searchParams.has('code') && !url.searchParams.has('error')) {
    const online = fetch(request);
    event.waitUntil(online.then(response => preserveShell(response.clone())).catch(() => {}));
    event.respondWith(online.catch(async () => (await caches.match(SHELL)) ?? Response.error()));
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(caches.open(CACHE).then(async cache => (await cache.match(request)) ?? fetch(request)));
  }
});
