
const sw: any = globalThis;
// @ts-ignore vite-plugin-pwa injects the release manifest here.
const injectedManifest = self.__WB_MANIFEST as (string | { url: string; revision?: string })[];

const CACHE_PREFIX = "fashion-hub-release-";
const entries = injectedManifest;
const identity = entries.map((entry: any) => typeof entry === "string" ? entry : `${entry.url}:${entry.revision ?? ""}`).join("|");
const RELEASE_CACHE = `${CACHE_PREFIX}${identity.length}-${identity.slice(-32).replace(/[^a-zA-Z0-9_-]/g, "_")}`;
const OLD_SHARED_CACHE = "fashion-hub-static-v1";

sw.addEventListener("install", (event: any) => {
  event.waitUntil((async () => {
    const cache = await caches.open(RELEASE_CACHE);
    try {
      const assets = Array.from(new Set<string>(entries.map((entry: any) => typeof entry === "string" ? entry : entry.url)));
      await cache.addAll(assets);
      await sw.skipWaiting();
    } catch (error) {
      await caches.delete(RELEASE_CACHE);
      throw error;
    }
  })());
});

sw.addEventListener("activate", (event: any) => {
  event.waitUntil((async () => {
    await sw.clients.claim();
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== RELEASE_CACHE || name === OLD_SHARED_CACHE).map((name) => caches.delete(name)));
  })());
});

sw.addEventListener("message", (event: any) => {
  if (event.data?.type === "ACTIVATE_READY_RELEASE") void sw.skipWaiting();
});

sw.addEventListener("fetch", (event: any) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== sw.location.origin || url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") {
    event.respondWith((async () => (await caches.open(RELEASE_CACHE)).match("/index.html") ?? fetch(request))());
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(RELEASE_CACHE);
    return (await cache.match(request)) ?? fetch(request);
  })());
});

sw.addEventListener("push", (event: any) => {
  let data: { title?: string; body?: string; url?: string } = {};
  try { data = event.data?.json() ?? {}; } catch { data = {}; }
  event.waitUntil(sw.registration.showNotification(data.title ?? "Store Manager", { body: data.body ?? "You have a store reminder.", icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", data: { url: data.url ?? "/entries" } }));
});

sw.addEventListener("notificationclick", (event: any) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? "/entries", sw.location.origin).href;
  event.waitUntil(sw.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients: any[]) => {
    const existing = clients[0];
    if (existing) return existing.focus().then(() => existing.navigate(url));
    return sw.clients.openWindow(url);
  }));
});
