const sw: any = globalThis;
// @ts-ignore vite-plugin-pwa replaces this token during the production build.
sw.__precacheManifest = self.__WB_MANIFEST;
const STATIC_CACHE = "fashion-hub-static-v1";
sw.addEventListener("install", (event: any) => {
  const urls: string[] = Array.from(new Set<string>((sw.__precacheManifest ?? []).map((entry: any) => typeof entry === "string" ? entry : entry.url)));
  event.waitUntil(sw.caches.open(STATIC_CACHE).then((cache: Cache) => cache.addAll(urls)).then(() => sw.skipWaiting()));
});
sw.addEventListener("activate", (event: any) => event.waitUntil((async () => {
  await sw.clients.claim();
  const clients = await sw.clients.matchAll({ type: "window", includeUncontrolled: true });
  await Promise.all(clients.map((client: any) => client.navigate(client.url)));
})()));
sw.addEventListener("fetch", (event: any) => {
  if (event.request.method === "GET" && new URL(event.request.url).origin === sw.location.origin) {
    event.respondWith(sw.caches.match(event.request).then((cached: Response | undefined) => cached ?? fetch(event.request)));
  }
});

sw.addEventListener("push", (event: any) => {
  let data: { title?: string; body?: string; url?: string } = {};
  try { data = event.data?.json() ?? {}; } catch { data = {}; }
  event.waitUntil(sw.registration.showNotification(data.title ?? "Store Manager", {
    body: data.body ?? "You have a store reminder.",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    data: { url: data.url ?? "/entries" },
  }));
});

sw.addEventListener("notificationclick", (event: any) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? "/entries", sw.location.origin).href;
  event.waitUntil(sw.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients: any[]) => {
    const existing = clients.find((client: any) => "focus" in client);
    if (existing) return existing.focus().then(() => existing.navigate(url));
    return sw.clients.openWindow(url);
  }));
});
