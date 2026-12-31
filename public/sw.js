// App-shell cache so the installed app opens offline. Google API calls are never cached.
const CACHE = 'expense-shell-v2';
// Large OCR files, kept across app updates; their folder name carries the version.
const OCR_CACHE = 'expense-ocr-v7';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add('/')));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== OCR_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  const store = (key, response, cacheName = CACHE) => {
    if (response.ok) {
      const copy = response.clone();
      caches.open(cacheName).then((cache) => cache.put(key, copy));
    }
    return response;
  };

  if (request.mode === 'navigate') {
    // Network first, so a new deployment is picked up right away.
    event.respondWith(
      fetch(request)
        .then((res) => store('/', res))
        .catch(() => caches.match('/')),
    );
  } else if (url.pathname.startsWith('/assets/')) {
    // Vite asset names are content-hashed, so cached copies never go stale.
    event.respondWith(caches.match(request).then((hit) => hit ?? fetch(request).then((res) => store(request, res))));
  } else if (url.pathname.startsWith('/tesseract/')) {
    event.respondWith(
      caches.match(request).then((hit) => hit ?? fetch(request).then((res) => store(request, res, OCR_CACHE))),
    );
  }
});
