const CACHE_NAME = 'toolyfi-shell-v3';
const APP_SHELL = [
  '/',
  '/manifest.json',
  '/favicon.svg',
  '/images/toolyfi-header-emblem.png'
];

function isProductionHost() {
  return self.location.hostname === 'toolyfi.com' || self.location.hostname === 'www.toolyfi.com';
}

self.addEventListener('install', (event) => {
  if (!isProductionHost()) {
    self.skipWaiting();
    return;
  }
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  if (!isProductionHost()) {
    event.waitUntil(
      caches.keys()
        .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
        .then(() => self.registration.unregister())
        .then(() => self.clients.claim())
    );
    return;
  }
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (!isProductionHost()) return;
  if (event.request.method !== 'GET') return;

  const requestUrl = new URL(event.request.url);
  if (requestUrl.origin !== self.location.origin) return;
  if (requestUrl.pathname.startsWith('/__') || requestUrl.pathname.endsWith('/admin.html')) return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (
          response.status === 200 &&
          !response.redirected &&
          (event.request.destination === 'document' ||
            event.request.destination === 'script' ||
            event.request.destination === 'style')
        ) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() =>
        caches.match(event.request).then((cached) => {
          if (cached) return cached;
          if (requestUrl.pathname === '/' || requestUrl.pathname === '/index.html') {
            return caches.match('/');
          }
          return Response.error();
        })
      )
  );
});
