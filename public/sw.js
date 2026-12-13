const CACHE_NAME = "bhoomi-pwa-v3";
const PRECACHE_URLS = [
  "/",
  "/icon-192x192.png",
  "/icon-512x512.png",
  "/badge-72x72.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && !res.redirected && url.pathname === "/") {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(() => caches.match(req).then((cached) => cached || caches.match("/")))
    );
    return;
  }

  if (url.pathname.startsWith("/_next/static/") || /\.(png|svg|ico|css|woff2?)$/i.test(url.pathname)) {
    // Network-first so updated app bundles load immediately while staying offline-capable
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
  }
});

self.addEventListener("push", (event) => {
  let data = {
    title: "BHOOMI Irrigation Alert",
    body: "Check your field irrigation status.",
    url: "/alerts",
    tag: "bhoomi-alert",
    severity: "warning",
  };
  if (event.data) {
    try {
      const parsed = event.data.json();
      data = {
        title: parsed.title || data.title,
        body: parsed.body || data.body,
        url: parsed.url || data.url,
        tag: parsed.tag || data.tag,
        severity: parsed.severity || data.severity,
      };
    } catch {
      const txt = event.data.text();
      if (txt) data.body = txt;
    }
  }

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title, {
        body: data.body,
        icon: "/icon-192x192.png",
        badge: "/badge-72x72.png",
        vibrate: [150, 75, 150],
        tag: data.tag,
        renotify: true,
        requireInteraction: data.severity === "critical",
        data: { url: data.url, dateOfArrival: Date.now() },
      }),
      self.clients
        .matchAll({ type: "window", includeUncontrolled: true })
        .then((clients) => {
          for (const client of clients) {
            client.postMessage({ type: "BHOOMI_PUSH_RECEIVED", payload: data });
          }
        })
        .catch(() => undefined),
    ])
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  // Safely read the target URL from the notification payload.
  let targetUrl = "/alerts";
  try {
    const notifData = event.notification.data || {};
    if (notifData && typeof notifData.url === "string" && notifData.url) {
      targetUrl = notifData.url;
    }
  } catch {
    // Use default /alerts if data is unreadable.
  }

  const fullUrl = new URL(targetUrl, self.location.origin).href;

  event.waitUntil(
    (async () => {
      // Try to focus an existing BHOOMI window and navigate it to /alerts.
      const windowClients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      for (const client of windowClients) {
        if ("focus" in client) {
          try {
            await client.focus();
            if ("navigate" in client && client.url !== fullUrl) {
              await client.navigate(fullUrl);
            }
            return;
          } catch {
            // Try the next available client.
          }
        }
      }

      // No usable existing window: open a new one showing the alerts page.
      if (self.clients.openWindow) {
        await self.clients.openWindow(fullUrl);
      }
    })()
  );
});

self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const res = await fetch("/api/notifications/push-subscribe", { cache: "no-store" });
        const j = await res.json();
        if (!j?.vapidPublicKey) return;
        const padding = "=".repeat((4 - (j.vapidPublicKey.length % 4)) % 4);
        const base64 = (j.vapidPublicKey + padding).replace(/-/g, "+").replace(/_/g, "/");
        const rawData = atob(base64);
        const appKey = new Uint8Array(rawData.length);
        for (let i = 0; i < rawData.length; i += 1) appKey[i] = rawData.charCodeAt(i);
        const sub = await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appKey,
        });
        await fetch("/api/notifications/push-subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(sub.toJSON()),
        });
      } catch {
        // Non-fatal: user can also resubscribe manually from /alerts
      }
    })()
  );
});
