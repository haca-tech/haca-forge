/*
 * HACA Team-Space service worker (Phase PWA). It exists only so the portal can be installed as an
 * app. It caches nothing: no offline mode, no API or data caching, no push, no background sync.
 * Every request goes to the network exactly as it would without this file, so a new deploy loads
 * on the next open. Served with Cache-Control: no-cache (public/_headers).
 */

self.addEventListener('install', () => {
  // Take over from an older worker straight away.
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Remove any cache an older version may have left behind.
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // Other origins (the API host, the live socket, direct uploads, file storage, fonts): untouched.
  if (url.origin !== self.location.origin) return;
  // The API through the web host (/api/*), the socket path, sign-in and uploads: untouched.
  if (/^\/(api|socket\.io|auth|uploads)(\/|$)/.test(url.pathname)) return;
  // Everything else also goes straight to the network: no respondWith, so the browser handles it.
});
