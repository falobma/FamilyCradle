self.addEventListener("push", (event) => {
  let payload;
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data?.text() ?? "" };
  }
  event.waitUntil(
    self.registration.showNotification(payload.title || "FamilyCradle", {
      body: payload.body || "You have a new reminder.",
      tag: payload.tag || "familycradle-reminder",
      data: { url: payload.url || "/account" },
      icon: "/icons/familycradle.svg",
      badge: "/icons/familycradle.svg",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(
    event.notification.data?.url || "/account",
    self.location.origin,
  );
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clients) => {
        const existing = clients.find((client) => "focus" in client);
        if (existing && "navigate" in existing) {
          return existing.navigate(url.href).then((client) => client?.focus());
        }
        return self.clients.openWindow(url.href);
      }),
  );
});
