// Service worker : permet d'installer l'app et de l'ouvrir même avec une connexion lente.
// Changez CACHE (v1 → v2…) à chaque mise à jour pour forcer le rafraîchissement.
const CACHE = "hos-v14";
const SHELL = ["./", "index.html", "style.css", "app.js", "questions.js", "config.js", "manifest.json", "icon.svg", "icon-192.png", "icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // On ne met jamais en cache les données Supabase.
  if (url.hostname.endsWith("supabase.co")) return;
  const sameOrigin = url.origin === location.origin;
  if (!sameOrigin && url.hostname !== "cdn.jsdelivr.net") return;
  // Réseau d'abord (toujours la dernière version), cache en secours hors-ligne.
  e.respondWith(
    fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
      return res;
    }).catch(() => caches.match(req).then((r) => r || caches.match("index.html")))
  );
});
