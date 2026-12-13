import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DetectionEvent, NotificationEvent } from '../services/socket';

export interface Notification {
  id: string;
  type: 'detection' | 'info' | 'warning' | 'success' | 'error';
  title: string;
  message: string;
  timestamp: Date;
  read: boolean;
  data?: {
    detectionId?: string;
    category?: string;
    confidence?: number;
    senderName?: string;
    chatName?: string;
    accountName?: string;
    url?: string;
  };
}

interface NotificationState {
  // Notifications list (recent notifications)
  notifications: Notification[];
  unreadCount: number;

  // Push subscription state
  pushEnabled: boolean;
  pushPermission: NotificationPermission;

  // WebSocket connection state
  socketConnected: boolean;

  // PWA install state
  installPromptAvailable: boolean;
  isInstalled: boolean;

  // Actions
  addNotification: (notification: Omit<Notification, 'id' | 'timestamp' | 'read'>) => void;
  addDetection: (detection: DetectionEvent) => void;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
  clearNotifications: () => void;
  removeNotification: (id: string) => void;

  // State setters
  setPushEnabled: (enabled: boolean) => void;
  setPushPermission: (permission: NotificationPermission) => void;
  setSocketConnected: (connected: boolean) => void;
  setInstallPromptAvailable: (available: boolean) => void;
  setIsInstalled: (installed: boolean) => void;
}

// Maximum notifications to keep in store
const MAX_NOTIFICATIONS = 50;

export const useNotificationStore = create<NotificationState>()(
  persist(
    (set, get) => ({
      notifications: [],
      unreadCount: 0,
      pushEnabled: false,
      pushPermission: 'default' as NotificationPermission,
      socketConnected: false,
      installPromptAvailable: false,
      isInstalled: false,

      addNotification: (notification) => {
        const id = `notif-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
        const newNotification: Notification = {
          ...notification,
          id,
          timestamp: new Date(),
          read: false,
        };

        set((state) => {
          const notifications = [newNotification, ...state.notifications].slice(0, MAX_NOTIFICATIONS);
          return {
            notifications,
            unreadCount: state.unreadCount + 1,
          };
        });
      },

      addDetection: (detection: DetectionEvent) => {
        const { addNotification } = get();
        addNotification({
          type: 'detection',
          title: `Alert: ${detection.category.replace(/_/g, ' ')}`,
          message: `From ${detection.senderName} in ${detection.chatName}`,
          data: {
            detectionId: detection.id,
            category: detection.category,
            confidence: detection.confidence,
            senderName: detection.senderName,
            chatName: detection.chatName,
            accountName: detection.accountName,
            url: `/detections?id=${detection.id}`,
          },
        });
      },

      markAsRead: (id) => {
        set((state) => {
          const notification = state.notifications.find((n) => n.id === id);
          if (!notification || notification.read) return state;

          return {
            notifications: state.notifications.map((n) =>
              n.id === id ? { ...n, read: true } : n
            ),
            unreadCount: Math.max(0, state.unreadCount - 1),
          };
        });
      },

      markAllAsRead: () => {
        set((state) => ({
          notifications: state.notifications.map((n) => ({ ...n, read: true })),
          unreadCount: 0,
        }));
      },

      clearNotifications: () => {
        set({ notifications: [], unreadCount: 0 });
      },

      removeNotification: (id) => {
        set((state) => {
          const notification = state.notifications.find((n) => n.id === id);
          const wasUnread = notification && !notification.read;
          return {
            notifications: state.notifications.filter((n) => n.id !== id),
            unreadCount: wasUnread ? Math.max(0, state.unreadCount - 1) : state.unreadCount,
          };
        });
      },

      setPushEnabled: (enabled) => set({ pushEnabled: enabled }),
      setPushPermission: (permission) => set({ pushPermission: permission }),
      setSocketConnected: (connected) => set({ socketConnected: connected }),
      setInstallPromptAvailable: (available) => set({ installPromptAvailable: available }),
      setIsInstalled: (installed) => set({ isInstalled: installed }),
    }),
    {
      name: 'notification-storage',
      // Only persist notifications and unread count using partialize
      partialize: (state) => ({
        notifications: state.notifications,
        unreadCount: state.unreadCount,
      } as NotificationState),
      // Custom serialization for Date objects
      storage: {
        getItem: (name) => {
          const str = localStorage.getItem(name);
          if (!str) return null;
          const data = JSON.parse(str);
          // Convert timestamp strings back to Date objects
          if (data?.state?.notifications) {
            data.state.notifications = data.state.notifications.map((n: Notification) => ({
              ...n,
              timestamp: new Date(n.timestamp),
            }));
          }
          return data;
        },
        setItem: (name, value) => {
          localStorage.setItem(name, JSON.stringify(value));
        },
        removeItem: (name) => {
          localStorage.removeItem(name);
        },
      },
    }
  )
);
