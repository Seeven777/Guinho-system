/* Guinho System — service worker mínimo.
   Cache só de assets estáticos; API e páginas autenticadas sempre da rede. */
const CACHE = 'guinho-static-v2';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/icon.svg', '/manifest.webmanifest'])));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE && k !== 'guinho-push-targets-v1').map((k) => caches.delete(k))),
    ),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;
  if (url.pathname.startsWith('/api/')) return; // nunca cachear dados
  if (url.pathname.startsWith('/_next/static/') || url.pathname === '/icon.svg') {
    event.respondWith(
      caches.match(event.request).then(
        (cached) =>
          cached ||
          fetch(event.request).then((res) => {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(event.request, copy));
            return res;
          }),
      ),
    );
  }
});

/* ------------------------------------------------ notificações da moto
   Push chega com tag da OS; o destino exato (/c/<token>) fica guardado só
   neste aparelho ao ativar, nunca no servidor. */
const PUSH_TARGETS_CACHE = 'guinho-push-targets-v1';
const PUSH_TARGETS_KEY = '/__guinho_push_targets__';

async function readPushTargets() {
  try {
    const cache = await caches.open(PUSH_TARGETS_CACHE);
    const res = await cache.match(PUSH_TARGETS_KEY);
    return res ? await res.json() : {};
  } catch {
    return {};
  }
}

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type !== 'guinho-push-target' || !data.tag) return;
  event.waitUntil((async () => {
    const targets = await readPushTargets();
    if (data.path && /^\/c\/[A-Za-z0-9_-]+$/.test(data.path)) {
      targets[data.tag] = data.path;
    } else {
      delete targets[data.tag];
    }
    const cache = await caches.open(PUSH_TARGETS_CACHE);
    await cache.put(
      PUSH_TARGETS_KEY,
      new Response(JSON.stringify(targets), {
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  })());
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }
  const title = payload.title || 'Guinho Moto Peças';
  const options = {
    body: payload.body || 'Sua moto teve uma atualização. Toque para acompanhar.',
    icon: '/icon.svg',
    badge: '/icon.svg',
    tag: payload.tag || 'guinho-order',
    renotify: true,
    data: { tag: payload.tag || '', url: payload.url || '/cliente' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const tag = (event.notification.data && event.notification.data.tag) || '';
    const targets = await readPushTargets();
    const path = targets[tag]
      || (event.notification.data && event.notification.data.url)
      || '/cliente';
    const url = new URL(path, self.location.origin).href;
    const clients = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    });
    for (const client of clients) {
      if (client.url === url && 'focus' in client) return client.focus();
    }
    if (self.clients.openWindow) return self.clients.openWindow(url);
    return undefined;
  })());
});
