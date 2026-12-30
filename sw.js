/* Stude-Co SW v11 – shell cache + persistent Web Push */
const CACHE = 'studeco-shell-v11-1.0.7';
const SHELL = [
  './',
  './index.html',
  './dashboard.html',
  './login.html',
  './css/styles.css',
  './js/config.js',
  './offline.html',
  './assets/logo-sm.png',
  './assets/logo.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL).catch(() => {})).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname.includes('supabase') || url.pathname.includes('/api')) return;
  event.respondWith(
    caches.match(req).then((cached) =>
      cached || fetch(req).catch(() => caches.match('./offline.html'))
    )
  );
});

self.addEventListener('push', (event) => {
  let data = {
    title: 'Stude-Co',
    body: 'You have a new update on Stude-Co',
    url: './dashboard.html',
    tag: 'studeco-general'
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      data = Object.assign(data, parsed);
    }
  } catch (e) {
    try { data.body = event.data.text(); } catch (e2) {}
  }
  const options = {
    body: data.body || '',
    icon: './assets/logo.png',
    badge: './assets/logo-sm.png',
    tag: data.tag || 'studeco-general',
    renotify: true,
    requireInteraction: false,
    data: { url: data.url || './dashboard.html' },
    vibrate: [120, 60, 120],
    actions: [
      { action: 'open', title: 'Open' },
      { action: 'dismiss', title: 'Dismiss' }
    ]
  };
  event.waitUntil(self.registration.showNotification(data.title || 'Stude-Co', options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') return;
  const target = (event.notification.data && event.notification.data.url) || './dashboard.html';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) {
          try { client.navigate(target); } catch (e) {}
          return client.focus();
        }
      }
      if (clients.openWindow) return clients.openWindow(target);
    })
  );
});

self.addEventListener('pushsubscriptionchange', (event) => {
  // Browser rotated subscription – client will re-subscribe on next visit
  event.waitUntil(self.registration.pushManager.getSubscription().then(() => {}));
});
