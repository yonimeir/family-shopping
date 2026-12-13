// Service worker shell v3 (push + iOS PWA support)
const CACHE_NAME = 'ein-klum-shell-v2';
const PRECACHE_URLS = ['./', './index.html', './manifest.webmanifest'];
const NETWORK_TIMEOUT_MS = 3500;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          PRECACHE_URLS.map((url) =>
            cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined)
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function networkWithTimeout(request, ms = NETWORK_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('network timeout')), ms);
    fetch(request).then(
      (res) => {
        clearTimeout(timer);
        resolve(res);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Never intercept cross-origin APIs (Firestore, Gemini, OpenAI, Anthropic, Fonts).
  if (url.origin !== self.location.origin) return;

  // Always hit the network directly for Android app version, push configuration, live price snapshots, privacy policy, and standalone course mini-site.
  if (
    url.pathname.includes('/course/') ||
    url.pathname.endsWith('/course') ||
    url.pathname.endsWith('/privacy.html') ||
    url.pathname.endsWith('/android-version.json') ||
    url.pathname.endsWith('/push-config.json') ||
    url.pathname.endsWith('/prices-snapshot.json')
  ) {
    return;
  }

  // Navigation requests (HTML): Network-First with HTTP cache revalidation (`no-cache`)
  // so GitHub Pages updates appear immediately despite its 10m max-age header.
  if (request.mode === 'navigate') {
    const netReq = new Request(request, { cache: 'no-cache' });
    event.respondWith(
      networkWithTimeout(netReq)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cachedHtml = (await caches.match('./index.html')) || (await caches.match('./'));
          return cachedHtml || new Response('Offline', { status: 503, statusText: 'Offline' });
        })
    );
    return;
  }

  // Hashed Vite static assets & local product images: Cache-First / SWR for instant offline load.
  if (url.pathname.includes('/assets/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }

  // Other same-origin static files (manifest, icons): Network-First with cache fallback.
  event.respondWith(
    networkWithTimeout(request)
      .then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        return cached || new Response('', { status: 504, statusText: 'Offline' });
      })
  );
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    try {
      const txt = event.data ? event.data.text() : '';
      payload = txt ? { data: { body: txt } } : {};
    } catch {
      payload = {};
    }
  }

  const data = payload.data || {};
  const notif = payload.notification || {};
  const type = data.type || 'chat';
  const title = data.title || notif.title || 'אין כלום בבית';
  const body = data.body || notif.body || '';
  const targetUrl = type === 'chat' ? './?chat=1' : './';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: './fridge-icon.png',
      badge: './fridge-icon.png',
      dir: 'rtl',
      lang: 'he',
      tag: 'ein-klum-' + type,
      renotify: true,
      data: { type, url: targetUrl },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const type = data.type || 'chat';
  const targetUrl = data.url || './';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const scope = self.registration.scope;
      for (const client of clients) {
        if (client.url.startsWith(scope) && 'focus' in client) {
          return client.focus().then((focused) => {
            if (type === 'chat' && focused) {
              focused.postMessage({ type: 'OPEN_CHAT' });
            }
            return focused;
          });
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
