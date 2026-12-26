// Firebase Cloud Messaging background service worker (no secrets embedded)
// Configure messagingSenderId from your Firebase project when deploying to Cloudflare Pages.
self.addEventListener('push', (event) => {
  if (!event.data) return;
  try {
    const payload = event.data.json();
    const title = payload.notification?.title || 'UsTwo';
    const body = payload.notification?.body || 'New update waiting in your private space.';
    event.waitUntil(
      self.registration.showNotification(title, {
        body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        data: payload.data || {},
      }),
    );
  } catch {
    // Ignore malformed push payload
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      if (clients.length > 0) return clients[0].focus();
      return self.clients.openWindow('/');
    }),
  );
});
