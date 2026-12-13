const DEFAULT_ICON = "/icon-192.png";
const DEFAULT_URL = "/";

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    const parsed = event.data ? event.data.json() : {};
    payload = parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    payload = { title: "Cryptonic", body: event.data ? event.data.text() : "" };
  }
  const data = payload.data && typeof payload.data === "object" ? payload.data : {};
  const targetUrl = typeof data.url === "string" && data.url ? data.url : DEFAULT_URL;
  event.waitUntil(
    self.registration.showNotification(payload.title ?? "Cryptonic", {
      body: payload.body ?? "",
      icon: typeof payload.icon === "string" && payload.icon ? payload.icon : DEFAULT_ICON,
      badge: typeof payload.badge === "string" && payload.badge ? payload.badge : DEFAULT_ICON,
      tag: payload.tag,
      renotify: true,
      data: { ...data, url: targetUrl }
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target =
    typeof event.notification.data?.url === "string" && event.notification.data.url
      ? event.notification.data.url
      : DEFAULT_URL;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url && "focus" in client) {
          return client.focus().then(() => {
            if (typeof client.navigate === "function") return client.navigate(target);
            return client;
          });
        }
      }
      return self.clients.openWindow ? self.clients.openWindow(target) : undefined;
    })
  );
});
