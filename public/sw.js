// notes service worker: lets the home-screen app open without a connection.
//
// - Pages: network first (always the latest deploy when online); a copy of each
//   page you opened is kept and served when the network is gone.
// - /_next/static: content-hashed, so cache first, kept for good. Icons and the
//   manifest: from the cache, refreshed in the background (their names don't change).
// - API calls are never touched: note data has its own offline copy and
//   journal in IndexedDB (lib/sync).

const STATIC_CACHE = 'notes-static-v1';
const PAGE_CACHE = 'notes-pages-v1';
const KEEP = [STATIC_CACHE, PAGE_CACHE];
const BASE = '/notes';
const NAV_TIMEOUT_MS = 5000;

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(PAGE_CACHE)
      .then((c) => c.add(new Request(BASE, { cache: 'reload' })))
      .catch(() => {}),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('notes-') && !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Content-hashed build output never changes under its name; icons and the manifest keep their names
// across deploys, so they are served from the cache but refreshed behind it.
const isHashed = (url) => url.pathname.startsWith(`${BASE}/_next/static/`);
const isStatic = (url) => /\.(?:png|svg|ico|woff2?|webmanifest)$/.test(url.pathname) || url.pathname === `${BASE}/manifest.json`;

function pageKey(url) {
  // One copy per page; query strings (?notebook=1) don't make new pages.
  return new Request(url.origin + url.pathname.replace(/\/$/, ''));
}

async function fromNetworkFirst(request, url) {
  const cache = await caches.open(PAGE_CACHE);
  const network = fetch(request).then((res) => {
    if (res.ok && res.type === 'basic' && !res.redirected) cache.put(pageKey(url), res.clone()).catch(() => {});
    return res;
  });
  // Slow networks: after a while, a kept copy is better than a white screen.
  const timeout = new Promise((resolve) => setTimeout(resolve, NAV_TIMEOUT_MS, null));
  try {
    const res = await Promise.race([network, timeout.then(() => cache.match(pageKey(url)))]);
    if (res) return res;
    return await network;
  } catch {
    const kept = await cache.match(pageKey(url));
    if (kept) return kept;
    return offlinePage(cache);
  }
}

async function offlinePage(cache) {
  // The library is always kept (install), and it works offline from its own cache.
  const home = await cache.match(new Request(self.location.origin + BASE));
  if (home) {
    const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#000"><title>notes</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#000;color:#fff;font:15px/1.5 -apple-system,system-ui,sans-serif;text-align:center;padding:24px"><div><p style="font-size:19px;font-weight:600;margin:0 0 6px">This page isn’t on this device yet</p><p style="color:rgba(255,255,255,.64);margin:0 0 18px">You’re offline. Notes you’ve opened before are still here.</p><a href="${BASE}" style="display:inline-block;padding:10px 18px;border-radius:999px;background:#fff;color:#000;text-decoration:none;font-weight:600">Your notes</a></div></body>`;
    return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
  return Response.error();
}

/** The kept copy now, and a fresh one into the cache behind it (the next load gets that). */
function staleWhileRevalidate(event, request) {
  const fresh = fetch(request);
  const kept = fresh.then((res) => {
    if (!res.ok || res.type !== 'basic') return;
    const copy = res.clone(); // now, before the page can start reading the body
    return caches.open(STATIC_CACHE).then((c) => c.put(request, copy));
  });
  event.waitUntil(kept.catch(() => {}));
  return caches
    .open(STATIC_CACHE)
    .then((c) => c.match(request))
    .then((hit) => hit || fresh);
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && res.type === 'basic') cache.put(request, res.clone()).catch(() => {});
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname !== BASE && !url.pathname.startsWith(`${BASE}/`)) return;
  if (url.pathname.startsWith(`${BASE}/api/`)) return;
  if (request.mode === 'navigate') {
    event.respondWith(fromNetworkFirst(request, url));
  } else if (isHashed(url)) {
    event.respondWith(cacheFirst(request));
  } else if (isStatic(url)) {
    event.respondWith(staleWhileRevalidate(event, request));
  }
  // Everything else (RSC payloads, prefetches): straight to the network.
});
