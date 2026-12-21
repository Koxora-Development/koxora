// Workbox retires obsolete chunks on activation. Preserve one generation of
// immutable scripts/styles so other open tabs can lazy-load them offline.
/// <reference lib="webworker" />
function retainPreviousAssets(entry: string, currentFiles: string[]) {
  const worker = self as unknown as ServiceWorkerGlobalScope;
  const current = new Set(currentFiles);
  const prefix = 'koxora-previous-assets-';
  const name = prefix + entry;
  async function retain() {
    const cache = await caches.open(name);
    for (const id of await caches.keys()) {
      if (
        !id.startsWith('workbox-precache-') ||
        !id.endsWith(worker.registration.scope)
      )
        continue;
      const precache = await caches.open(id);
      for (const request of await precache.keys()) {
        const url = new URL(request.url);
        if (
          url.origin !== worker.location.origin ||
          url.search ||
          !/^\/assets\/[\w.-]+-[\w-]{8}\.(js|css)$/.test(url.pathname) ||
          current.has(url.pathname.slice(1))
        )
          continue;
        const response = await precache.match(request);
        if (!response?.ok) continue;
        await cache.put(request, response);
      }
    }
  }
  // An installing update can fail or wait indefinitely. Only retire older
  // fallback caches once the new build takes over.
  worker.addEventListener('activate', (event) =>
    event.waitUntil(
      (async () => {
        for (const id of await caches.keys()) {
          if (id.startsWith(prefix) && id !== name) await caches.delete(id);
        }
      })(),
    ),
  );
  worker.addEventListener('install', (event) => event.waitUntil(retain()));
  worker.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);
    if (
      event.request.method === 'GET' &&
      url.origin === worker.location.origin &&
      /^\/assets\/[\w.-]+-[\w-]{8}\.(js|css)$/.test(url.pathname) &&
      !current.has(url.pathname.slice(1))
    ) {
      event.respondWith(
        caches
          .match(event.request, { cacheName: name })
          .then((response) => response ?? fetch(event.request)),
      );
    }
  });
}
export default retainPreviousAssets;
