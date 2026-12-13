/**
 * Adapter types to abstract WhatsApp library implementation details
 * This allows the rest of the backend to work with a stable interface
 * regardless of the underlying library (whatsapp-web.js or Baileys)
 */

export interface AdapterMessage {
  /** Unique message ID */
  id: string;
  /** Remote JID (chat ID) */
  from: string;
  /** Participant JID for group messages */
  participant?: string;
  /** Message timestamp (Unix milliseconds) */
  timestamp: number;
  /** Whether the message was sent by the user (fromMe) */
  fromMe: boolean;
  /** Message body/content */
  body?: string;
  /** Whether the message has media */
  hasMedia: boolean;
  /** Media data if present */
  media?: AdapterMedia;
  /** Message type */
  type: 'text' | 'image' | 'audio' | 'video' | 'ptt' | 'poll' | 'document' | 'sticker' | 'unknown';
  /** Sender's push name (display name) if available */
  pushName?: string;
  /** Raw message for advanced operations */
  raw: any;
}

export interface AdapterMedia {
  /** Media data as buffer */
  data: Buffer;
  /** MIME type */
  mimetype: string;
  /** Filename if available */
  filename?: string;
}

export interface AdapterContact {
  /** Contact JID */
  id: string;
  /** Contact name */
  name?: string;
  /** Contact push name */
  pushname?: string;
}

export interface AdapterChat {
  /** Chat JID */
  id: string;
  /** Chat name */
  name?: string;
  /** Whether it's a group */
  isGroup: boolean;
}





