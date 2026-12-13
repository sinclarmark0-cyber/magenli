import { WASocket } from 'baileys';

/**
 * Cached contact info resolved from WhatsApp contacts.upsert events.
 * Used to resolve LID (Linked ID) anonymous identifiers back to real phone numbers/names.
 */
export interface CachedContact {
  /** Phone number JID (e.g., "972xxxxxxxxx@s.whatsapp.net") */
  jid?: string;
  /** Contact name saved by account owner */
  name?: string;
  /** Push name (display name set by the contact) */
  notify?: string;
}

/**
 * Represents a WhatsApp client instance for a specific account
 * Used across WhatsApp services for client state management
 */
export interface UserClient {
  accountId: string;
  userId: string;
  socket: WASocket | null;
  isInitialized: boolean;
  isAuthenticated: boolean;
  currentQrCode: string | null;
  botSentMessageIds: Set<string>;
  reconnectAttempts: number;
  lastReconnectAttempt: number | null;
  isReconnecting: boolean;
  keepaliveTimer: NodeJS.Timeout | null;
  lastKeepaliveActivity: number | null;
  reconnectRetryTimer: NodeJS.Timeout | null;
}

/**
 * Constants for WhatsApp connection management
 */
export const WHATSAPP_CONSTANTS = {
  MAX_TRACKED_MESSAGES: 1000,
  MAX_RECONNECT_ATTEMPTS: 5,
  RECONNECT_BASE_DELAY: 5000, // 5 seconds
  RECONNECT_MAX_DELAY: 60000, // 60 seconds
  KEEPALIVE_TIMEOUT: 30000, // 30 seconds
  MAX_RECONNECTION_FAILURES_BEFORE_ALERT: 3,
  QR_PAIRING_WINDOW_MS: 10 * 60 * 1000, // 10 minutes
} as const;
