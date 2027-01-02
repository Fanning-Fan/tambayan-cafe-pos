const CACHE_NAME = "tambayan-pos-v42";
const ASSETS = [
  "./",
  "./index.html",
  "./menu.html",
  "./styles.css",
  "./firebase-config.js",
  "./cloud-sync.js",
  "./menu-data.js",
  "./qrcode-gen.js",
  "./thermal-printer.js",
  "./state-safety.js",
  "./pos.js",
  "./qr-menu.js",
  "./manifest.json",
  "./icon.svg"
];
const FIREBASE_CDN_ASSETS = [
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js",
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth-compat.js",
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore-compat.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all([
          ...ASSETS.map((url) =>
            fetch(new Request(url, { cache: "reload" })).then((res) => {
              if (res && res.ok) return cache.put(url, res);
            })
          ),
          ...FIREBASE_CDN_ASSETS.map((url) =>
            fetch(url)
              .then((res) => {
                if (res && res.ok) return cache.put(url, res);
              })
              .catch(() => {})
          )
        ])
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Intercept only same-origin static files & Firebase SDK CDN scripts (never live Firestore/Auth API streams!)
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  const isSameOrigin = url.origin === self.location.origin;
  const isFirebaseSdk = url.hostname === "www.gstatic.com" && url.pathname.startsWith("/firebasejs/");
  if (!isSameOrigin && !isFirebaseSdk) return;

  event.respondWith(
    new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          caches.match(event.request).then((cached) => {
            if (cached && !settled) {
              settled = true;
              resolve(cached);
            }
          });
        }
      }, 2500);

      const netReq = isSameOrigin ? new Request(event.request, { cache: "no-cache" }) : event.request;
      fetch(netReq)
        .then((networkRes) => {
          clearTimeout(timer);
          if (networkRes && networkRes.status === 200) {
            const copy = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          if (!settled) {
            settled = true;
            resolve(networkRes);
          }
        })
        .catch(() => {
          clearTimeout(timer);
          if (!settled) {
            settled = true;
            resolve(
              caches.match(event.request).then((exact) => exact || caches.match(event.request, { ignoreSearch: true }))
            );
          }
        });
    })
  );
});
