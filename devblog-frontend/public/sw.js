const CACHE_NAME = 'devblog-v6';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/site.webmanifest',
  '/android-chrome-192x192.png',
  '/android-chrome-512x512.png',
  '/maskable-icon-192x192.png',
  '/maskable-icon-512x512.png',
  '/apple-touch-icon.png',
  '/favicon.ico',
  '/favicon-16x16.png',
  '/favicon-32x32.png',
  '/favicon-64x64.png',
  '/favicon-128x128.png',
  '/logo.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      );
    })
  );
  self.clients.claim();
});

// Network-first for HTML, cache-first for assets, offline fallback to app shell
// Never intercept non-GET requests (POST/PUT/DELETE go straight to the network)
self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') {
    return;
  }

  // Never cache API/auth traffic (Supabase REST, storage, realtime) — always
  // hit the network so chat data stays fresh. Only static assets are cached.
  try {
    const hostname = new URL(request.url).hostname;
    if (hostname.endsWith('supabase.co') || hostname === 'api.supabase.ai') {
      return;
    }
  } catch (err) {
    // ignore malformed URLs
  }

  // HTML pages - network first, fall back to cache, then to app shell
  if (request.mode === 'navigate' || request.destination === 'document') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(request, clone);
          });
          return response;
        })
        .catch(() =>
          caches.match(request).then(
            (cached) => cached || caches.match('/index.html')
          )
        )
    );
    return;
  }

  // Everything else - cache first, update in background
  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      const fetchPromise = fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(request, clone);
            });
          }
          return networkResponse;
        })
        .catch(() => cachedResponse);

      return cachedResponse || fetchPromise;
    })
  );
});

// --- Web Push (background notifications when the app is closed) ---
// Fire-and-forget: if a push platform (e.g. Supabase web push) is ever
// connected, incoming pushes are surfaced here. Data payload format:
// { title?, body?/message?, icon?, url? }
self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (err) {
    payload = { body: event.data ? event.data.text() : 'You have a new DevBlog notification' };
  }

  const title = payload.title || 'DevBlog';
  const options = {
    body: payload.body || payload.message || 'You have a new DevBlog notification',
    icon: payload.icon || '/maskable-icon-192x192.png',
    badge: '/favicon-32x32.png',
    tag: payload.tag || 'devblog-push',
    data: { url: payload.url || '/' },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      return clients.openWindow(url);
    })
  );
});
