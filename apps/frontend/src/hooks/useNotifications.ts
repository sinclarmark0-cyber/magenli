import { useEffect, useCallback, useRef } from 'react';
import { useNotificationStore } from '../store/notificationStore';
import { useAuthStore } from '../store/authStore';
import { socketService, type DetectionEvent, type NotificationEvent } from '../services/socket';
import {
  isPushSupported,
  getNotificationPermission,
  subscribeToPush,
  unsubscribeFromPush,
  getCurrentPushSubscription,
  wasPushEnabled,
} from '../services/pushSubscription';

/**
 * Hook for managing notifications (push + websocket)
 */
export function useNotifications() {
  const { isAuthenticated } = useAuthStore();
  const {
    notifications,
    unreadCount,
    pushEnabled,
    pushPermission,
    socketConnected,
    addDetection,
    addNotification,
    markAsRead,
    markAllAsRead,
    clearNotifications,
    setPushEnabled,
    setPushPermission,
    setSocketConnected,
  } = useNotificationStore();

  // Track if we've initialized
  const initializedRef = useRef(false);

  /**
   * Initialize notifications on mount
   */
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;

    // Check push support and permission
    if (isPushSupported()) {
      const permission = getNotificationPermission();
      setPushPermission(permission);

      // Check if already subscribed
      getCurrentPushSubscription().then((sub) => {
        setPushEnabled(!!sub && permission === 'granted');
      });
    }
  }, [setPushEnabled, setPushPermission]);

  /**
   * Re-sync the push subscription with the server on launch/login.
   * Push subscriptions die silently over time (browser key rotation, iOS
   * evicting PWA subscriptions, server deleting the row after a 410 Gone),
   * and nothing else re-registers them — so push just stops while the UI
   * still shows "enabled". subscribeToPush() is idempotent: it reuses the
   * existing browser subscription and upserts it on the server, or creates
   * a fresh one if the old one is gone.
   */
  useEffect(() => {
    if (!isAuthenticated()) return;
    if (!isPushSupported()) return;
    if (getNotificationPermission() !== 'granted') return;
    if (!wasPushEnabled()) return;

    subscribeToPush().then((result) => {
      if (result.success) {
        setPushEnabled(true);
      }
    });
  }, [isAuthenticated, setPushEnabled]);

  /**
   * Connect WebSocket when authenticated
   */
  useEffect(() => {
    if (isAuthenticated()) {
      socketService.connect();

      // Listen for connection state changes
      const unsubscribeConnected = socketService.on<{ connected: boolean }>(
        'connected',
        ({ connected }) => {
          setSocketConnected(connected);
        }
      );

      // Listen for detection events
      const unsubscribeDetection = socketService.on<DetectionEvent>(
        'detection',
        (detection) => {
          addDetection(detection);
        }
      );

      // Listen for general notification events (disconnect alerts, etc.)
      const unsubscribeNotification = socketService.on<NotificationEvent>(
        'notification',
        (notification) => {
          addNotification(notification);
        }
      );

      return () => {
        unsubscribeConnected();
        unsubscribeDetection();
        unsubscribeNotification();
        socketService.disconnect();
      };
    } else {
      socketService.disconnect();
      setSocketConnected(false);
    }
  }, [isAuthenticated, addDetection, setSocketConnected]);

  /**
   * Subscribe to push notifications
   */
  const enablePush = useCallback(async (): Promise<{
    success: boolean;
    error?: string;
  }> => {
    const result = await subscribeToPush();
    if (result.success) {
      setPushEnabled(true);
      setPushPermission('granted');
    }
    return result;
  }, [setPushEnabled, setPushPermission]);

  /**
   * Unsubscribe from push notifications
   */
  const disablePush = useCallback(async (): Promise<{
    success: boolean;
    error?: string;
  }> => {
    const result = await unsubscribeFromPush();
    if (result.success) {
      setPushEnabled(false);
    }
    return result;
  }, [setPushEnabled]);

  /**
   * Request notification permission (for prompting user)
   */
  const requestPermission = useCallback(async (): Promise<NotificationPermission> => {
    if (!isPushSupported()) {
      return 'denied';
    }

    const permission = await Notification.requestPermission();
    setPushPermission(permission);
    return permission;
  }, [setPushPermission]);

  /**
   * Show a local notification (for testing)
   */
  const showLocalNotification = useCallback(
    (title: string, body: string, type: 'info' | 'warning' | 'success' | 'error' = 'info') => {
      addNotification({
        type,
        title,
        message: body,
      });
    },
    [addNotification]
  );

  return {
    // State
    notifications,
    unreadCount,
    pushEnabled,
    pushPermission,
    socketConnected,
    isPushSupported: isPushSupported(),

    // Actions
    enablePush,
    disablePush,
    requestPermission,
    markAsRead,
    markAllAsRead,
    clearNotifications,
    showLocalNotification,
  };
}
