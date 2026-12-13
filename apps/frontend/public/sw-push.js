/**
 * Custom Service Worker for Push Notifications
 * This file handles push events even when the app is closed
 */

// Default notification options
const DEFAULT_ICON = '/icons/icon-192x192.png';
const DEFAULT_BADGE = '/icons/badge-72x72.png';

/**
 * Handle incoming push notifications
 */
self.addEventListener('push', (event) => {
  console.log('[SW] Push received:', event);

  let data = {
    title: 'Magenli Alert',
    body: 'You have a new notification',
    icon: DEFAULT_ICON,
    badge: DEFAULT_BADGE,
  };

  // Parse push data if available
  if (event.data) {
    try {
      const payload = event.data.json();
      data = {
        title: payload.title || data.title,
        body: payload.body || data.body,
        icon: payload.icon || DEFAULT_ICON,
        badge: payload.badge || DEFAULT_BADGE,
        tag: payload.tag,
        data: payload.data || {},
      };
    } catch (e) {
      console.error('[SW] Failed to parse push data:', e);
      // Try as text
      data.body = event.data.text() || data.body;
    }
  }

  const options = {
    body: data.body,
    icon: data.icon,
    badge: data.badge,
    tag: data.tag || 'default',
    renotify: true, // Vibrate even if notification with same tag exists
    requireInteraction: true, // Keep notification until user interacts
    vibrate: [200, 100, 200], // Vibration pattern
    data: {
      url: data.data?.url || '/',
      detectionId: data.data?.detectionId,
      timestamp: Date.now(),
    },
    actions: [
      {
        action: 'view',
        title: 'View Details',
      },
      {
        action: 'dismiss',
        title: 'Dismiss',
      },
    ],
  };

  // Show the notification
  event.waitUntil(
    self.registration.showNotification(data.title, options)
  );
});

/**
 * Handle notification clicks
 */
self.addEventListener('notificationclick', (event) => {
  console.log('[SW] Notification clicked:', event);

  const notification = event.notification;
  const action = event.action;
  const data = notification.data || {};

  // Close the notification
  notification.close();

  // Handle different actions
  if (action === 'dismiss') {
    // Just close the notification
    return;
  }

  // Default action or 'view' action - open the app
  const urlToOpen = data.url || '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        // Check if app is already open
        for (const client of clientList) {
          // If app is open, focus it and navigate
          if ('focus' in client) {
            return client.focus().then((focusedClient) => {
              if ('navigate' in focusedClient) {
                return focusedClient.navigate(urlToOpen);
              }
              return focusedClient;
            });
          }
        }

        // App not open, open new window
        if (clients.openWindow) {
          return clients.openWindow(urlToOpen);
        }
      })
  );
});

/**
 * Handle notification close (swipe away)
 */
self.addEventListener('notificationclose', (event) => {
  console.log('[SW] Notification closed:', event);
  // Could send analytics here
});

/**
 * Handle push subscription change (browser regenerated keys)
 */
self.addEventListener('pushsubscriptionchange', (event) => {
  console.log('[SW] Push subscription changed:', event);

  // Re-subscribe with new keys
  event.waitUntil(
    self.registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: event.oldSubscription?.options?.applicationServerKey,
    }).then((newSubscription) => {
      // Send new subscription to server
      // This would need to be handled by the frontend on next load
      console.log('[SW] New subscription:', newSubscription.toJSON());
    }).catch((err) => {
      console.error('[SW] Failed to resubscribe:', err);
    })
  );
});

console.log('[SW] Push notification service worker loaded');
