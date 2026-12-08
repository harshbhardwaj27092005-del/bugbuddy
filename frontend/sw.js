/**
 * BugBuddy Service Worker (PWA Offline Engine)
 * - Precaches app shell (HTML, CSS, JS, errors.json, icons) + optional fonts
 * - Network-first for /api/ requests with friendly offline JSON fallback
 * - Cache-first for static same-origin assets & offline fallback page
 */
'use strict';

const CACHE_VERSION = 'bugbuddy-v7';

const PRECACHE_URLS = [
  './',
  './index.html',
  './offline.html',
  './manifest.json',
  './css/variables.css',
  './css/styles.css',
  './js/state.js',
  './js/db.js',
  './js/router.js',
  './js/api.js',
  './js/result.js',
  './js/htmlcss-linter.js',
  './js/runner.js',
  './js/pyodide-worker.js',
  './js/library.js',
  './js/records.js',
  './js/input-tools.js',
  './js/challenge.js',
  './js/duck.js',
  './js/keyboard.js',
  './js/home.js',
  './js/app.js',
  './data/errors.json',
  './assets/icon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/icon-maskable-512.png',
  './assets/apple-touch-icon.png'
];

const OPTIONAL_FONT_CSS =
  'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&family=Space+Grotesk:wght@600;700&display=swap';

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      await cache.addAll(PRECACHE_URLS);
      try {
        await cache.add(OPTIONAL_FONT_CSS);
      } catch (_err) {
        // Ignore font fetch failures when installing offline.
      }
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== CACHE_VERSION)
          .map((oldKey) => caches.delete(oldKey))
      );
      await self.clients.claim();
    })()
  );
});

async function handleApiNetworkFirst(request) {
  try {
    return await fetch(request);
  } catch (_err) {
    return new Response(
      JSON.stringify({
        error:
          'You are offline right now. AI Explain needs internet, par Error Library, History aur Saved offline chal rahe hain!'
      }),
      {
        status: 503,
        statusText: 'Service Unavailable',
        headers: { 'Content-Type': 'application/json' }
      }
    );
  }
}

function isAppCodeOrDocument(url, isNavigate) {
  if (isNavigate) return true;
  if (url.origin !== self.location.origin) return false;
  const path = url.pathname || '';
  return (
    path === '/' ||
    path.endsWith('/') ||
    /\.(?:html|css|js|json|webmanifest)$/i.test(path)
  );
}

async function handleAppNetworkFirst(request, isNavigate) {
  try {
    const networkResp = await fetch(request, { cache: 'no-store' });
    if (networkResp && networkResp.status === 200) {
      const cache = await caches.open(CACHE_VERSION);
      cache.put(request, networkResp.clone());
    }
    return networkResp;
  } catch (_err) {
    const cached = await caches.match(request, { ignoreSearch: isNavigate });
    if (cached) return cached;
    if (isNavigate) {
      const shell = await caches.match('./index.html');
      if (shell) return shell;
      const offlinePage = await caches.match('./offline.html');
      if (offlinePage) return offlinePage;
    }
    return new Response('Offline', { status: 503, statusText: 'Offline' });
  }
}

async function handleCacheFirst(request, isNavigate) {
  const cached = await caches.match(request, { ignoreSearch: isNavigate });
  if (cached) return cached;

  try {
    const networkResp = await fetch(request);
    if (networkResp && (networkResp.status === 200 || networkResp.type === 'opaque')) {
      const cache = await caches.open(CACHE_VERSION);
      cache.put(request, networkResp.clone());
    }
    return networkResp;
  } catch (_err) {
    if (isNavigate) {
      const shell = await caches.match('./index.html');
      if (shell) return shell;
      const offlinePage = await caches.match('./offline.html');
      if (offlinePage) return offlinePage;
    }
    return new Response('Offline', { status: 503, statusText: 'Offline' });
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' && !request.url.includes('/api/')) {
    return;
  }

  const url = new URL(request.url);

  // Network-first for all /api/ endpoints (POST /api/explain, GET /api/health)
  if (url.pathname.includes('/api/')) {
    event.respondWith(handleApiNetworkFirst(request));
    return;
  }

  if (request.method !== 'GET') return;

  // Cache-first for same-origin static files & Google Fonts
  const isFont =
    url.hostname === 'fonts.googleapis.com' ||
    url.hostname === 'fonts.gstatic.com';

  if (url.origin === self.location.origin || isFont) {
    const isNavigate = request.mode === 'navigate';
    if (!isFont && isAppCodeOrDocument(url, isNavigate)) {
      event.respondWith(handleAppNetworkFirst(request, isNavigate));
    } else {
      event.respondWith(handleCacheFirst(request, isNavigate));
    }
  }
});
