/**
 * Type definitions and serialization helpers for SQLite migration
 *
 * Since SQLite doesn't support PostgreSQL enums and arrays natively,
 * we store these as strings and provide helpers for serialization/deserialization.
 */

// ============================================================================
// Enum Replacements (formerly PostgreSQL enums)
// ============================================================================

export const MessageType = {
  TEXT: 'TEXT',
  AUDIO: 'AUDIO',
  VIDEO: 'VIDEO',
  IMAGE: 'IMAGE',
  POLL: 'POLL',
  STICKER: 'STICKER',
} as const;

export type MessageType = typeof MessageType[keyof typeof MessageType];

export const HarmCategory = {
  THREATS_VIOLENCE: 'THREATS_VIOLENCE',
  HARASSMENT: 'HARASSMENT',
  HATE_SPEECH: 'HATE_SPEECH',
  SEXUAL_CONTENT: 'SEXUAL_CONTENT',
  SELF_HARM: 'SELF_HARM',
  PROFANITY: 'PROFANITY',
  // Context-dependent: requires at least 20 prior messages in the same chat
  // to be considered. Evaluated only by text/audio analysis (not vision).
  RUDE_DISRESPECTFUL: 'RUDE_DISRESPECTFUL',
  POLL: 'POLL',
} as const;

export type HarmCategory = typeof HarmCategory[keyof typeof HarmCategory];

export const BehavioralPattern = {
  GROOMING: 'GROOMING',
  MANIPULATION: 'MANIPULATION',
  ESCALATION: 'ESCALATION',
  ISOLATION: 'ISOLATION',
  CONTROLLING: 'CONTROLLING',
  EMOTIONAL_ABUSE: 'EMOTIONAL_ABUSE',
  PEER_PRESSURE: 'PEER_PRESSURE',
  INAPPROPRIATE_CONTACT: 'INAPPROPRIATE_CONTACT',
} as const;

export type BehavioralPattern = typeof BehavioralPattern[keyof typeof BehavioralPattern];

export const BehavioralAlertStatus = {
  ACTIVE: 'active',
  ACKNOWLEDGED: 'acknowledged',
  // Note: 'dismissed' status is deprecated but may exist in older database records
} as const;

export type BehavioralAlertStatus = typeof BehavioralAlertStatus[keyof typeof BehavioralAlertStatus];

export const BehavioralRiskLevel = {
  NONE: 'none',
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
  CRITICAL: 'critical',
} as const;

export type BehavioralRiskLevel = typeof BehavioralRiskLevel[keyof typeof BehavioralRiskLevel];

export function isValidBehavioralPattern(value: string): value is BehavioralPattern {
  return Object.values(BehavioralPattern).includes(value as BehavioralPattern);
}

export function isValidBehavioralAlertStatus(value: string): value is BehavioralAlertStatus {
  return Object.values(BehavioralAlertStatus).includes(value as BehavioralAlertStatus);
}

export const Feedback = {
  CORRECT: 'CORRECT',
  FALSE_POSITIVE: 'FALSE_POSITIVE',
} as const;

export type Feedback = typeof Feedback[keyof typeof Feedback];

// ============================================================================
// Validation Functions
// ============================================================================

export function isValidMessageType(value: string): value is MessageType {
  return Object.values(MessageType).includes(value as MessageType);
}

export function isValidHarmCategory(value: string): value is HarmCategory {
  return Object.values(HarmCategory).includes(value as HarmCategory);
}

export function isValidFeedback(value: string): value is Feedback {
  return Object.values(Feedback).includes(value as Feedback);
}

// ============================================================================
// Array Serialization Helpers (for AppConfig.enabledCategories)
// ============================================================================

/**
 * Serialize HarmCategory array to JSON string for SQLite storage
 * @param categories - Array of harm categories
 * @returns JSON string representation
 */
export function serializeCategories(categories: HarmCategory[]): string {
  return JSON.stringify(categories);
}

/**
 * Deserialize JSON string back to HarmCategory array
 * @param json - JSON string from database
 * @returns Array of harm categories, empty array if invalid
 */
export function deserializeCategories(json: string | null | undefined): HarmCategory[] {
  if (!json) return [];

  try {
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];

    // Validate all entries are valid HarmCategory values
    return parsed.filter((cat): cat is HarmCategory => isValidHarmCategory(cat));
  } catch (error) {
    console.error('Failed to deserialize categories:', error);
    return [];
  }
}

// ============================================================================
// Context Messages Serialization (for Detection.contextMessages)
// ============================================================================

export interface ContextMessage {
  role: string;
  content: string;
  timestamp?: string;
  [key: string]: any; // Allow additional fields
}

/**
 * Serialize context messages array to JSON string for SQLite storage
 * @param messages - Array of context messages
 * @returns JSON string representation
 */
export function serializeContextMessages(messages: ContextMessage[]): string {
  return JSON.stringify(messages);
}

/**
 * Deserialize JSON string back to context messages array
 * @param json - JSON string from database
 * @returns Array of context messages, empty array if invalid
 */
export function deserializeContextMessages(json: string | null | undefined): ContextMessage[] {
  if (!json) return [];

  try {
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed;
  } catch (error) {
    console.error('Failed to deserialize context messages:', error);
    return [];
  }
}

// ============================================================================
// Default Values (for new records)
// ============================================================================

/**
 * Get default enabled categories for new AppConfig
 */
export function getDefaultEnabledCategories(): HarmCategory[] {
  return [
    HarmCategory.THREATS_VIOLENCE,
    HarmCategory.HARASSMENT,
    HarmCategory.HATE_SPEECH,
    HarmCategory.SEXUAL_CONTENT,
    HarmCategory.SELF_HARM,
    HarmCategory.PROFANITY,
    HarmCategory.RUDE_DISRESPECTFUL,
    HarmCategory.POLL,
  ];
}

/**
 * Get serialized default enabled categories string
 */
export function getDefaultEnabledCategoriesString(): string {
  return serializeCategories(getDefaultEnabledCategories());
}
