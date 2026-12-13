import { api } from './api';

/**
 * Service for managing Web Push subscription
 */

interface VapidKeyResponse {
  publicKey: string | null;
  enabled: boolean;
}

interface SubscribeResponse {
  success: boolean;
  subscriptionId: string;
}

interface SubscriptionStatus {
  pushEnabled: boolean;
  pushSubscriptions: number;
  websocketConnections: number;
  isOnline: boolean;
}

const VAPID_KEY_STORAGE_KEY = 'magenli-last-vapid-key';
const PUSH_ENABLED_STORAGE_KEY = 'magenli-push-enabled';

/**
 * Whether the user has enabled push on this device and not disabled it since.
 * Used to re-sync the subscription with the server on app launch: push
 * subscriptions expire or get evicted over time (browser key rotation, iOS
 * PWA eviction, server removing the row after a 410 Gone), and without an
 * automatic re-register push silently stops while the UI shows "enabled".
 */
export function wasPushEnabled(): boolean {
  try {
    return localStorage.getItem(PUSH_ENABLED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function setPushEnabledFlag(enabled: boolean): void {
  try {
    if (enabled) {
      localStorage.setItem(PUSH_ENABLED_STORAGE_KEY, '1');
    } else {
      localStorage.removeItem(PUSH_ENABLED_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors (e.g., private mode)
  }
}

/**
 * Convert URL-safe base64 string to Uint8Array for VAPID key
 */
function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, '+')
    .replace(/_/g, '/');

  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);

  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/**
 * Convert an ArrayBuffer back to a URL-safe base64 string.
 */
function arrayBufferToUrlBase64(buffer: ArrayBuffer | null | undefined): string | null {
  if (!buffer) return null;
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window
    .btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
}

function getStoredVapidKey(): string | null {
  try {
    return localStorage.getItem(VAPID_KEY_STORAGE_KEY);
  } catch {
    return null;
  }
}

function setStoredVapidKey(key: string | null): void {
  try {
    if (key) {
      localStorage.setItem(VAPID_KEY_STORAGE_KEY, key);
    } else {
      localStorage.removeItem(VAPID_KEY_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors (e.g., private mode)
  }
}

/**
 * Get the VAPID public key from the server
 */
export async function getVapidPublicKey(): Promise<VapidKeyResponse> {
  const response = await api.get<VapidKeyResponse>('/notifications/vapid-key');
  return response.data;
}

/**
 * Check if push notifications are supported on iOS
 * iOS 16.4+ supports push, but only when installed as PWA
 */
export function isIOSPWA(): boolean {
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return isIOS && isStandalone;
}

/**
 * Check if push notifications are supported in this browser
 */
export function isPushSupported(): boolean {
  const hasBasicSupport = (
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );

  if (!hasBasicSupport) {
    return false;
  }

  // On iOS, push is only supported when installed as PWA (16.4+)
  if (isIOSPWA()) {
    return true;
  }

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  if (isIOS) {
    return false;
  }

  return true;
}

/**
 * Get current notification permission status
 */
export function getNotificationPermission(): NotificationPermission {
  if (!('Notification' in window)) {
    return 'denied';
  }
  return Notification.permission;
}

/**
 * Request notification permission
 */
export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (!('Notification' in window)) {
    console.warn('Notifications not supported');
    return 'denied';
  }

  const result = await Notification.requestPermission();
  console.log('Notification permission:', result);
  return result;
}

/**
 * Get the current push subscription from the browser
 */
export async function getCurrentPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) {
    return null;
  }

  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    return subscription;
  } catch (error) {
    console.error('Failed to get push subscription:', error);
    return null;
  }
}

/**
 * Subscribe to push notifications
 */
export async function subscribeToPush(): Promise<{
  success: boolean;
  subscription?: PushSubscription;
  error?: string;
}> {
  try {
    // Check browser support
    if (!isPushSupported()) {
      return { success: false, error: 'Push notifications not supported in this browser' };
    }

    // Request permission
    const permission = await requestNotificationPermission();
    if (permission !== 'granted') {
      return { success: false, error: 'Notification permission denied' };
    }

    // Get VAPID key from server
    const vapidResponse = await getVapidPublicKey();
    if (!vapidResponse.enabled || !vapidResponse.publicKey) {
      return { success: false, error: 'Push notifications not configured on server' };
    }

    // Get service worker registration
    const registration = await navigator.serviceWorker.ready;

    // Check for existing subscription
    let subscription = await registration.pushManager.getSubscription();

    // If the server rotated its VAPID keys, an existing browser subscription
    // was created for the old key and will be rejected by the push service.
    // Detect that and unsubscribe so we subscribe fresh with the current key.
    if (subscription) {
      const existingKey = arrayBufferToUrlBase64(
        subscription.options?.applicationServerKey as ArrayBuffer | undefined,
      );
      const serverKey = vapidResponse.publicKey;
      const storedKey = getStoredVapidKey();
      if (existingKey !== serverKey || (storedKey && storedKey !== serverKey)) {
        console.log(
          'VAPID key changed (existing:', existingKey, 'stored:', storedKey, 'server:', serverKey,
          '). Unsubscribing old subscription and resubscribing.',
        );
        try {
          await subscription.unsubscribe();
        } catch (e) {
          console.warn('Failed to unsubscribe stale push subscription:', e);
        }
        subscription = null;
      }
    }

    // Create new subscription if needed
    if (!subscription) {
      const applicationServerKey = urlBase64ToUint8Array(vapidResponse.publicKey);
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey.buffer as ArrayBuffer,
      });
    }

    setStoredVapidKey(vapidResponse.publicKey);

    // Get subscription keys
    const keys = subscription.toJSON().keys;
    if (!keys?.p256dh || !keys?.auth) {
      return { success: false, error: 'Invalid subscription keys' };
    }

    // Send subscription to server
    const response = await api.post<SubscribeResponse>('/notifications/push/subscribe', {
      endpoint: subscription.endpoint,
      keys: {
        p256dh: keys.p256dh,
        auth: keys.auth,
      },
    });

    if (response.data.success) {
      setPushEnabledFlag(true);
      console.log('Push subscription registered:', response.data.subscriptionId);
      return { success: true, subscription };
    }

    return { success: false, error: 'Failed to register subscription on server' };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('Push subscription failed:', error);
    return { success: false, error: message };
  }
}

/**
 * Unsubscribe from push notifications
 */
export async function unsubscribeFromPush(): Promise<{ success: boolean; error?: string }> {
  try {
    const subscription = await getCurrentPushSubscription();
    if (!subscription) {
      return { success: true }; // Already unsubscribed
    }

    // Unsubscribe from browser
    await subscription.unsubscribe();

    // Remove from server
    await api.delete('/notifications/push/unsubscribe', {
      data: { endpoint: subscription.endpoint },
    });

    setStoredVapidKey(null);
    setPushEnabledFlag(false);
    console.log('Push subscription removed');
    return { success: true };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('Push unsubscribe failed:', error);
    return { success: false, error: message };
  }
}

/**
 * Get notification status from server
 */
export async function getNotificationStatus(): Promise<SubscriptionStatus> {
  const response = await api.get<SubscriptionStatus>('/notifications/status');
  return response.data;
}

/**
 * Send a test notification (for debugging)
 */
export async function sendTestNotification(): Promise<void> {
  const registration = await navigator.serviceWorker.ready;
  await registration.showNotification('Test Notification', {
    body: 'This is a test notification from Magenli',
    icon: '/icons/icon-192x192.png',
    badge: '/icons/badge-72x72.png',
    tag: 'test-notification',
  });
}
