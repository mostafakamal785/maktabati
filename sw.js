// Offline support: the app shell is cached on install; fonts are cached the first time they load.
const VERSION = "maktabati-v27";
const SHELL = ["./", "index.html", "style.css", "app.js", "data.js", "catalog.js", "shelves.js", "filters.js", "features.js", "recall.js", "home.js", "suggest.js", "care.js", "reasons.js", "block.js", "backup.js", "reader.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png"];
const WAIT = 4000; // on a weak network, fall back to the saved copy after this long

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, {cache: "reload"})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  // only this app's old caches: other apps on the same github.io address keep theirs
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("maktabati-") && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// an answer worth keeping: a success, and not a web page handed back for a script, style or data file
function good(request, response){
  if (!response.ok) return false;
  const page = (response.headers.get("content-type") || "").includes("text/html");
  return !page || request.mode === "navigate" || !/\.(js|css|json|webmanifest|png)$/.test(new URL(request.url).pathname);
}
async function fromNetwork(e){
  const req = e.request;
  const saved = await caches.match(req, {ignoreSearch: true, cacheName: VERSION});
  // no-cache: ask the server each time, so a new app.js never meets yesterday's style.css from the browser cache
  const fresh = fetch(req, req.mode === "navigate" ? undefined : {cache: "no-cache"}).then(r => {
    if (good(req, r)){ const c = r.clone(); e.waitUntil(caches.open(VERSION).then(x => x.put(req, c))); return r; }
    return saved || (r.ok ? Response.error() : r);
  });
  const offline = () => saved || (req.mode === "navigate" ? caches.match("index.html", {cacheName: VERSION}) : Response.error());
  if (!saved) return fresh.catch(offline);
  return Promise.race([fresh.catch(() => saved), new Promise(res => setTimeout(() => res(saved), WAIT))]);
}
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (u.origin === location.origin) e.respondWith(fromNetwork(e));
  else if (/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname))
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => { const c = res.clone(); caches.open(VERSION).then(x => x.put(e.request, c)); return res; })));
});
