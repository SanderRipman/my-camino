// Retire the old runtime cache. Portal navigation and requests use the network.
const OLD_PORTAL_CACHE_PREFIX = 'aidme-vida-shell-';

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(OLD_PORTAL_CACHE_PREFIX))
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
