// Study mate AI service worker: lets phones install the app and shows a friendly page when offline.
// Pages and scripts always come from the network first (so updates show at once); nothing from /api/ is ever stored.
const CACHE = "sm-shell-v4", SHELL = ["/", "/app.js", "/papers.js", "/topics.js", "/bounds.js", "/manifest.webmanifest", "/icons/icon-192.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/") || u.pathname.startsWith("/file/")) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok && SHELL.includes(u.pathname)) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request).then((r) => r || (e.request.mode === "navigate" ? caches.match("/") : Response.error()))));
});
// Study reminders. The push has no text in it, so ask the app what to say; if that fails (signed out, offline), say something general.
self.addEventListener("push", (e) => e.waitUntil((async () => {
  let m = { title: "Time to study", body: "Open Study mate AI for today's practice.", go: "home" };
  try { const r = await fetch("/api/reminders/message", { credentials: "same-origin" }); if (r.ok) m = { ...m, ...(await r.json()) }; } catch {}
  await self.registration.showNotification(m.title, { body: m.body, icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", tag: "study", data: { go: m.go } });
})()));
self.addEventListener("notificationclick", (e) => { e.notification.close(); e.waitUntil((async () => {
  const go = String(e.notification.data?.go || "home"), open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  if (open.length) { open[0].postMessage({ go }); return open[0].focus(); }
  return self.clients.openWindow("/?go=" + encodeURIComponent(go));
})()); });
