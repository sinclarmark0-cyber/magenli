/// <reference lib="webworker" />
import { precacheAndRoute, cleanupOutdatedCaches } from 'workbox-precaching';
import { clientsClaim } from 'workbox-core';
import { registerRoute } from 'workbox-routing';
import { NetworkOnly, CacheFirst, StaleWhileRevalidate } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';

declare let self: ServiceWorkerGlobalScope;

// Default notification options
const DEFAULT_ICON = '/icons/icon-192x192.png';
const DEFAULT_BADGE = '/icons/badge-72x72.png';

// ============================================
// Workbox Caching Configuration
// ============================================

// Clean old caches from previous service worker versions
cleanupOutdatedCaches();

self.addEventListener('activate', (event) => {
  event.waitUntil(Promise.all([
    caches.delete('api-cache'),
    caches.delete('image-cache'),
  ]));
});

// Take control immediately
self.skipWaiting();
clientsClaim();

// Precache all assets built by Vite
// self.__WB_MANIFEST is injected by vite-plugin-pwa at build time
precacheAndRoute(self.__WB_MANIFEST);

// Keep private API responses out of Cache Storage and the HTTP cache.
registerRoute(
  ({ url }) => url.pathname === '/api' || url.pathname.startsWith('/api/'),
  new NetworkOnly({ fetchOptions: { cache: 'no-store' } }),
);

// Only cache images from the app's public asset directories.
registerRoute(
  ({ request, url, sameOrigin }) =>
    request.destination === 'image'
    && sameOrigin
    && (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')),
  new CacheFirst({
    cacheName: 'public-image-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 50,
        maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
      }),
    ],
  })
);

// Cache fonts with Cache First strategy
registerRoute(
  ({ request }) => request.destination === 'font',
  new CacheFirst({
    cacheName: 'font-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 20,
        maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
      }),
    ],
  })
);

// Cache static assets with Stale While Revalidate
registerRoute(
  ({ request }) =>
    request.destination === 'script' ||
    request.destination === 'style',
  new StaleWhileRevalidate({
    cacheName: 'static-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 50,
        maxAgeSeconds: 60 * 60 * 24 * 7, // 1 week
      }),
    ],
  })
);

// ============================================
// Push Notification Handling
// ============================================

interface PushPayload {
  title?: string;
  body?: string;
  icon?: string;
  badge?: string;
  tag?: string;
  data?: {
    url?: string;
    detectionId?: string;
  };
}

/**
 * Handle incoming push notifications
 */
self.addEventListener('push', (event: PushEvent) => {
  console.log('[SW] Push received:', event);

  let data: PushPayload = {
    title: 'Magenli Alert',
    body: 'You have a new notification',
    icon: DEFAULT_ICON,
    badge: DEFAULT_BADGE,
  };

  // Parse push data if available
  if (event.data) {
    try {
      const payload = event.data.json() as PushPayload;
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

  // Extended notification options (renotify is a valid Web API option but not in TypeScript's types)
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
  } as NotificationOptions & { renotify?: boolean };

  // Show the notification
  event.waitUntil(
    self.registration.showNotification(data.title!, options)
  );
});

/**
 * Handle notification clicks
 */
self.addEventListener('notificationclick', (event: NotificationEvent) => {
  console.log('[SW] Notification clicked:', event);

  const notification = event.notification;
  const action = event.action;
  const data = (notification.data as { url?: string; detectionId?: string }) || {};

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
    self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        // Check if app is already open
        for (const client of clientList) {
          // If app is open, focus it and navigate
          if ('focus' in client) {
            return (client as WindowClient).focus().then((focusedClient) => {
              if ('navigate' in focusedClient) {
                return focusedClient.navigate(urlToOpen);
              }
              return focusedClient;
            });
          }
        }

        // App not open, open new window
        if (self.clients.openWindow) {
          return self.clients.openWindow(urlToOpen);
        }
        return null;
      })
  );
});

/**
 * Handle notification close (swipe away)
 */
self.addEventListener('notificationclose', (event: NotificationEvent) => {
  console.log('[SW] Notification closed:', event);
  // Could send analytics here
});

/**
 * Handle push subscription change (browser regenerated keys)
 */
self.addEventListener('pushsubscriptionchange', (event: Event) => {
  console.log('[SW] Push subscription changed:', event);
  // The frontend will handle re-subscription on next load
});

console.log('[SW] Service worker with push notifications loaded');
