/* Service Worker oficial MiBabysitter.cl — Web Push (Ítem #45)
 * Nota: NO cachea bundles HTML/JS para evitar versiones obsoletas en Vercel.
 */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {
      title: "MiBabysitter.cl",
      body: event.data ? event.data.text() : "Tienes una nueva actualización.",
    };
  }

  const title = payload.title || "MiBabysitter.cl";
  const body = payload.body || "Toca para ver el detalle en la app.";
  const targetUrl = payload.url || "/";
  const tag = payload.tag || "mibabysitter-general";
  const suppressIfFocused = Boolean(payload.suppressIfFocused);

  const options = {
    body,
    icon: payload.icon || "/icon-192.png",
    badge: payload.badge || "/icon-192.png",
    tag,
    renotify: Boolean(payload.renotify),
    data: {
      url: targetUrl,
    },
  };

  event.waitUntil(
    (async () => {
      if (suppressIfFocused) {
        const allClients = await self.clients.matchAll({
          type: "window",
          includeUncontrolled: true,
        });
        const hasFocusedTab = allClients.some(
          (c) => c.visibilityState === "visible" && c.focused,
        );
        if (hasFocusedTab) return;
      }

      await self.registration.showNotification(title, options);
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const rawUrl =
    (event.notification.data && event.notification.data.url) || "/";
  const targetUrl = new URL(rawUrl, self.location.origin).href;

  event.waitUntil(
    (async () => {
      const clientList = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin)) {
          if ("navigate" in client && typeof client.navigate === "function") {
            try {
              await client.navigate(targetUrl);
            } catch {
              // Si el navegador bloquea navigate, enfocamos igualmente
            }
          }
          if ("focus" in client && typeof client.focus === "function") {
            return client.focus();
          }
        }
      }

      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })(),
  );
});
