import { io, Socket } from 'socket.io-client';

/**
 * Socket.IO client service for real-time notifications
 */

export interface DetectionEvent {
  id: string;
  category: string;
  confidence: number;
  senderName: string;
  chatName: string;
  accountId: string;
  accountName: string;
  timestamp: string;
}

export interface NotificationEvent {
  type: 'detection' | 'info' | 'warning' | 'success' | 'error';
  title: string;
  message: string;
  data?: Record<string, unknown>;
}

type EventCallback<T> = (data: T) => void;

class SocketService {
  private socket: Socket | null = null;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private listeners: Map<string, Set<EventCallback<unknown>>> = new Map();

  /**
   * Connect to the notifications WebSocket
   * Note: Token is no longer needed - httpOnly cookie is sent automatically
   */
  connect(): void {
    if (this.socket?.connected) {
      console.log('[Socket] Already connected');
      return;
    }

    // Determine the socket URL
    const apiUrl = import.meta.env.VITE_API_URL;
    const baseUrl = apiUrl === undefined
      ? 'http://localhost:3000'
      : (apiUrl || window.location.origin);

    console.log('[Socket] Connecting to:', baseUrl);

    this.socket = io(`${baseUrl}/notifications`, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: this.maxReconnectAttempts,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      withCredentials: true, // Send cookies with the request
    });

    this.setupEventHandlers();
  }

  /**
   * Disconnect from the WebSocket
   */
  disconnect(): void {
    if (this.socket) {
      console.log('[Socket] Disconnecting');
      this.socket.disconnect();
      this.socket = null;
    }
    this.reconnectAttempts = 0;
  }

  /**
   * Check if connected
   */
  isConnected(): boolean {
    return this.socket?.connected ?? false;
  }

  /**
   * Add event listener
   */
  on<T>(event: string, callback: EventCallback<T>): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(callback as EventCallback<unknown>);

    // Return unsubscribe function
    return () => {
      this.listeners.get(event)?.delete(callback as EventCallback<unknown>);
    };
  }

  /**
   * Remove event listener
   */
  off<T>(event: string, callback: EventCallback<T>): void {
    this.listeners.get(event)?.delete(callback as EventCallback<unknown>);
  }

  /**
   * Setup socket event handlers
   */
  private setupEventHandlers(): void {
    if (!this.socket) return;

    this.socket.on('connect', () => {
      console.log('[Socket] Connected');
      this.reconnectAttempts = 0;
      this.emit('connected', { connected: true });
    });

    this.socket.on('disconnect', (reason) => {
      console.log('[Socket] Disconnected:', reason);
      this.emit('connected', { connected: false });
    });

    this.socket.on('connect_error', (error) => {
      console.error('[Socket] Connection error:', error.message);
      this.reconnectAttempts++;
      if (this.reconnectAttempts >= this.maxReconnectAttempts) {
        console.error('[Socket] Max reconnection attempts reached');
      }
    });

    // Handle detection events
    this.socket.on('detection', (data: DetectionEvent) => {
      console.log('[Socket] Detection received:', data);
      this.emit('detection', data);
    });

    // Handle general notification events
    this.socket.on('notification', (data: NotificationEvent) => {
      console.log('[Socket] Notification received:', data);
      this.emit('notification', data);
    });

    // Ping/pong for connection health
    this.socket.on('pong', () => {
      console.log('[Socket] Pong received');
    });
  }

  /**
   * Emit event to listeners
   */
  private emit<T>(event: string, data: T): void {
    const callbacks = this.listeners.get(event);
    if (callbacks) {
      callbacks.forEach((callback) => {
        try {
          (callback as EventCallback<T>)(data);
        } catch (error) {
          console.error(`[Socket] Error in listener for ${event}:`, error);
        }
      });
    }
  }

  /**
   * Send ping to check connection
   */
  ping(): void {
    if (this.socket?.connected) {
      this.socket.emit('ping');
    }
  }
}

// Export singleton instance
export const socketService = new SocketService();

// Export types
export type { EventCallback };
